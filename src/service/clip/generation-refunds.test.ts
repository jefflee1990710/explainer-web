import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { ObjectId } from "mongodb";
import type { Project } from "@/model/project";
import type { GenerationJob } from "@/model/generation-job";
import { toPublicVideo } from "@/presentation/serialize";
import { toolInvocation } from "@/service/mcp/wallet-usage";

const load = createRequire(import.meta.url);
const key = () => `debit:mcp:${new ObjectId()}`;
const project = {
  _id: new ObjectId(), skillId: new ObjectId(), clerkUserId: "owner", status: "production",
  createdAt: new Date(), updatedAt: new Date(),
  frames: [
    { clipNumber: 1, position: "start", status: "completed", prompt: "", spendKey: key() },
    { clipNumber: 1, position: "end", status: "queued", prompt: "", spendKey: key(), stillQuote: { resolution: "2k", chargedUsd: 0.17 } },
  ],
  clips: [{ clipNumber: 1, status: "queued", chargedUsd: 0.71, spendKey: key(), durationSeconds: 5, prompt: "" }],
  subtitlePlates: [{ clipNumber: 1, status: "queued", chargedUsd: 0.03, spendKey: key() }],
} as Project;

test("public video strips wallet keys without changing stored quotes or keys", () => {
  const video = toPublicVideo(project);
  assert.doesNotMatch(JSON.stringify(video), /spendKey|:mcp:/);
  assert.equal(video.frames[1].stillQuote?.chargedUsd, 0.17);
  assert.ok(project.frames?.[1].spendKey && project.clips[0].spendKey && project.subtitlePlates?.[0].spendKey);
});

test("a later refresh refunds the specific frame, plate and video debits, including cancellation", async (t) => {
  const refunds: unknown[][] = [];
  // Replace only local persistence and billing before loading the services in this test process.
  function stub(path: string, overrides: object) {
    const original = load(path);
    const cached = load.cache[load.resolve(path)]!;
    cached.exports = { ...original, ...overrides };
    t.after(() => { cached.exports = original; });
  }
  stub("@/dao", {
    videosCollection: async () => ({
      findOne: async () => project,
      findOneAndUpdate: async () => project,
      updateOne: async () => ({ matchedCount: 1 }),
    }),
    generationJobsCollection: async () => ({ findOne: async () => null, findOneAndDelete: async () => ({}) }),
  });
  stub("@/service/billing/credits", { refundCreditUsd: async (...args: unknown[]) => { refunds.push(args); } });
  const pipeline: typeof import("@/service/higgsfield/pipeline") = load("@/service/higgsfield/pipeline");
  const plates: typeof import("@/service/higgsfield/subtitle-plate-job") = load("@/service/higgsfield/subtitle-plate-job");
  const videos: typeof import("./cancel-pending-video") = load("./cancel-pending-video");
  await toolInvocation.run({ clerkUserId: "owner", callId: new ObjectId() }, async () => {
    await pipeline.refundClaimedFailure({ kind: "frame", framePosition: "end", clipIndex: 0 }, project, "failed");
    await pipeline.refundClaimedFailure({ kind: "video", clipIndex: 0 }, project, "failed");
    await plates.syncSubtitlePlateJob({ projectId: project._id, clipIndex: 0 } as GenerationJob, "failed");
    await videos.cancelPendingClipVideo("owner", project, 1);
  });
  assert.deepEqual(refunds, [
    ["owner", 0.17, project.frames?.[1].spendKey],
    ["owner", 0.71, project.clips[0].spendKey],
    ["owner", 0.03, project.subtitlePlates?.[0].spendKey],
    ["owner", 0.71, project.clips[0].spendKey],
  ]);
});
