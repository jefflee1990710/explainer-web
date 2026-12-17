import type { ObjectId } from "mongodb";
import { generationJobsCollection, usersCollection, videosCollection } from "@/dao";
import { consumeCreditUsd, refundCreditUsd } from "@/service/billing/credits";
import { resolveUserUsdBalance } from "@/service/billing/credit-balance";
import { hasUnlimitedCredits } from "@/service/billing/unlimited-credits";
import { toUsdUnits } from "@/service/billing/usd";
import { insertPendingJob, kickJob } from "@/service/generation/task-store";
import { settledAutoVideoClips } from "@/service/clip/auto-video-list";
import { clipVideoQuote } from "@/service/clip-stage";
import { resolveClipProject } from "@/service/clip/clip-context";
import { hasJobSince } from "@/service/higgsfield/job-attempts";
import { videoKeyframeUrls } from "@/service/higgsfield/clip-keyframes";
import { mergeReadySubtitleFrames } from "@/service/higgsfield/merge-subtitle-frames";
import { submitDeferredEndIfNeeded } from "@/service/higgsfield/pipeline";
import {
  autoVideoDecision,
  chargedClipUsd,
  clipVideoCost,
  STUCK_CLAIM_MS,
} from "@/service/production-plan";
import { clipEndIsNextStart, clipSkipsEndStill } from "@/service/director/steady-stills";
import { usesTalkingHeadSubtitleOverlay } from "@/service/director/subtitle-plate";
import { isStandaloneEngineSkillSlug } from "@/service/opencut/standalone-engine-slugs";
import { resumeStandaloneEngineRender } from "@/service/opencut/resume-standalone-engine";
import type { Project, ProjectClip } from "@/model/project";
import { collectClipVideoBlobUrls } from "@/service/video/storage";
import { deleteExplainerBlobUrls } from "@/util/blob/delete-urls";

const IN_FLIGHT = new Set<ProjectClip["status"]>(["queued", "in_progress"]);

type StartResult = { ok: true } | { ok: false; error: string; retry?: boolean };

async function isStuckClaim(
  projectId: ObjectId,
  clipNumber: number,
  clip: ProjectClip,
): Promise<boolean> {
  if (clip.status !== "queued" || !clip.submittedAt) return false;
  const claimedAt = Date.parse(clip.submittedAt);
  if (Number.isNaN(claimedAt) || Date.now() - claimedAt <= STUCK_CLAIM_MS) return false;
  const jobs = await generationJobsCollection();
  const videoJobs = await jobs
    .find({ projectId, kind: "video", clipIndex: clipNumber - 1 })
    .toArray();
  return !hasJobSince(videoJobs, new Date(claimedAt));
}

// Claim one clip, charge it and queue its video job (Phase B runs at send time).
// Caller already checked the storyboard exists.
// Video starts once the stills it will send have files. Cinematic realistic
// whiteboard sends the start image only.
export async function claimAndStartClipVideo(
  clerkUserId: string,
  project: Project,
  clipNumber: number,
): Promise<StartResult> {
  const projects = await videosCollection();
  if (isStandaloneEngineSkillSlug(project.skillSlug)) {
    return resumeStandaloneEngineRender(project);
  }
  const row = project.phaseA?.clips.find((clip) => clip.clipNumber === clipNumber);
  if (!row) return { ok: false, error: "找不到這段分鏡" };
  const clipProj = resolveClipProject(project, clipNumber);
  // Plate may have landed after the still. Burn it on before this clip is sent.
  const overlay = usesTalkingHeadSubtitleOverlay({
    skillSlug: clipProj.skillSlug,
    styleId: clipProj.styleId,
  });
  if (overlay) {
    await mergeReadySubtitleFrames(project._id);
    const fresh = await projects.findOne({ _id: project._id });
    if (fresh) project = fresh;
  }
  const merged = overlay;
  const startOnly = clipSkipsEndStill(clipProj);
  const { start, end } = videoKeyframeUrls(project.frames, clipNumber, {
    merged,
    endFromNextStart: clipEndIsNextStart(clipProj, clipNumber),
  });
  if (!start || (!startOnly && !end)) {
    if (start && !startOnly && !end) {
      await submitDeferredEndIfNeeded(project._id, clipNumber).catch(() => {});
    }
    return {
      ok: false,
      error: merged ? "字幕還沒疊上畫格" : "這段的畫格還沒完成",
      retry: true,
    };
  }

  const skipBilling = Boolean(project.skipBilling);
  const submittedAt = new Date().toISOString();
  // Freeze the approved provider seconds before Phase B or any speech synthesis.
  const quote = clipVideoQuote(project, clipNumber);
  const cost = skipBilling ? 0 : quote.chargedUsd;
  const existing = project.clips.find((clip) => clip.clipNumber === clipNumber);
  const stuck = existing ? await isStuckClaim(project._id, clipNumber, existing) : false;
  if (existing && !stuck && IN_FLIGHT.has(existing.status)) {
    return { ok: false, error: "這段正在生成中", retry: true };
  }

  const claimed = existing
    ? await projects.findOneAndUpdate(
        {
          _id: project._id,
          clips: {
            $elemMatch: stuck
              ? { clipNumber, status: "queued", submittedAt: existing.submittedAt }
              : { clipNumber, status: { $nin: ["queued", "in_progress"] } },
          },
        },
        {
          $set: {
            "clips.$.status": "queued",
            "clips.$.submittedAt": submittedAt,
            "clips.$.durationSeconds": quote.durationSeconds,
            "clips.$.chargedUsd": cost,
            // Empty prompt makes the sender run Phase B for this attempt.
            "clips.$.prompt": "",
            "clips.$.mergedKeyframes": merged,
            status: "production",
            updatedAt: new Date(),
          },
          $unset: {
            "clips.$.spendKey": "",
            "clips.$.creditsCharged": "",
            "clips.$.voUrl": "",
            "clips.$.voOnsetSeconds": "",
            "clips.$.error": "",
            "clips.$.blobUrl": "",
            "clips.$.outputUrl": "",
            reelUrl: "",
            reelStatus: "",
            reelFingerprint: "",
            reelError: "",
            reelStep: "",
            reelAttempts: "",
            finalUrl: "",
            finalStatus: "",
            finalFingerprint: "",
            finalError: "",
            finalQueuedAt: "",
          },
        },
      )
    : await projects.findOneAndUpdate(
        { _id: project._id, "clips.clipNumber": { $ne: clipNumber } },
        {
          $push: {
            clips: {
              clipNumber,
              durationSeconds: quote.durationSeconds,
              prompt: "",
              status: "queued" as const,
              submittedAt,
              chargedUsd: cost,
              ...(merged ? { mergedKeyframes: true } : {}),
            },
          },
          $set: { status: "production", updatedAt: new Date() },
        },
      );
  if (!claimed) return { ok: false, error: "這段正在生成中", retry: true };
  // Taking over a stuck claim settles it: its charge had no job, so hand it back.
  if (stuck && !skipBilling) await refundCreditUsd(clerkUserId, chargedClipUsd(existing), existing?.spendKey);

  let spendKey: string | undefined;
  if (!skipBilling) {
    try {
      spendKey = await consumeCreditUsd(clerkUserId, cost);
    } catch (error) {
      await projects.updateOne(
        { _id: project._id },
        {
          $set: {
            "clips.$[clip].status": "failed",
            "clips.$[clip].error": error instanceof Error ? error.message : "扣款失敗",
            updatedAt: new Date(),
          },
        },
        { arrayFilters: [{ "clip.clipNumber": clipNumber, "clip.submittedAt": submittedAt }] },
      );
      return {
        ok: false,
        error: error instanceof Error ? error.message : "扣款失敗",
      };
    }
  }

  try {
    // Persist the debit before a worker or cancellation can see the job.
    if (spendKey) {
      const saved = await projects.updateOne(
        { _id: project._id, clips: { $elemMatch: { clipNumber, status: "queued", submittedAt } } },
        { $set: { "clips.$.spendKey": spendKey, updatedAt: new Date() } },
      );
      if (!saved.matchedCount) throw new Error("這段影片的排程已變更");
    }
    // Old video jobs would outrank the new claim in reconcile; replace them and delete old blobs.
    const jobs = await generationJobsCollection();
    const oldVideoJobs = await jobs
      .find({ projectId: project._id, kind: "video", clipIndex: clipNumber - 1 })
      .toArray();
    const oldUrls = collectClipVideoBlobUrls(project, [clipNumber], oldVideoJobs);
    await Promise.all([
      jobs.deleteMany({ projectId: project._id, kind: "video", clipIndex: clipNumber - 1 }),
      deleteExplainerBlobUrls(oldUrls),
    ]);
    const id = await insertPendingJob({
      projectId: project._id,
      clipIndex: clipNumber - 1,
      kind: "video",
    });
    kickJob(id);
  } catch (error) {
    // No job owns the charge: refund it here.
    const message = error instanceof Error ? error.message : "產片排程失敗";
    await compensateClipVideo(project, clipNumber, message, cost, submittedAt, spendKey);
    return { ok: false, error: message };
  }
  return { ok: true };
}

// Hand the credit back and mark the clip failed. For exits that leave the clip
// with no job to own its outcome, so a charged clip is never stranded `queued`.
async function compensateClipVideo(
  project: Project,
  clipNumber: number,
  message: string,
  cost: number,
  submittedAt: string,
  spendKey?: string,
) {
  if (!project.skipBilling && cost > 0) {
    await refundCreditUsd(project.clerkUserId, cost, spendKey);
  }
  const projects = await videosCollection();
  await projects.updateOne(
    { _id: project._id },
    {
      $set: {
        "clips.$[clip].status": "failed",
        "clips.$[clip].error": message,
        updatedAt: new Date(),
      },
    },
    { arrayFilters: [{ "clip.clipNumber": clipNumber, "clip.submittedAt": submittedAt }] },
  );
}

// Start videos for clips flagged by "產生全部影片", once both stills exist.
export async function queueAutoClipVideos(projectId: ObjectId) {
  const projects = await videosCollection();
  const project = await projects.findOne({ _id: projectId });
  const pending = project?.autoVideoClips;
  if (!project || !pending?.length) return;
  if (isStandaloneEngineSkillSlug(project.skillSlug)) {
    await resumeStandaloneEngineRender(project);
    await projects.updateOne(
      { _id: projectId },
      { $set: { autoVideoClips: [], updatedAt: new Date() } },
    );
    return;
  }

  const remaining: number[] = [];
  for (const clipNumber of pending) {
    const clipProj = resolveClipProject(project, clipNumber);
    const decision = autoVideoDecision(project.frames, project.clips, clipNumber, {
      startOnly: clipSkipsEndStill(clipProj),
      endFromNextStart: clipEndIsNextStart(clipProj, clipNumber),
      merged: usesTalkingHeadSubtitleOverlay({
        skillSlug: clipProj.skillSlug,
        styleId: clipProj.styleId,
      }),
    });
    if (decision === "wait") {
      remaining.push(clipNumber);
      continue;
    }
    if (decision !== "start") continue;

    const fresh = await projects.findOne({ _id: projectId });
    if (!fresh) return;
    if (!fresh.skipBilling) {
      // Skip auto-video silently if the wallet cannot cover this clip's video cost,
      // keeping the finished scene frame ready instead of marking the clip failed.
      const users = await usersCollection();
      const user = await users.findOne({ clerkUserId: fresh.clerkUserId });
      const cost = clipVideoCost(fresh, clipNumber);
      const balance = user ? resolveUserUsdBalance(user) : null;
      if (!user || (!hasUnlimitedCredits(user.email) && toUsdUnits(balance!.creditUsd) < toUsdUnits(cost))) {
        continue;
      }
    }
    const started = await claimAndStartClipVideo(fresh.clerkUserId, fresh, clipNumber);
    if (!started.ok && started.retry) remaining.push(clipNumber);
  }

  const settled = settledAutoVideoClips(pending, remaining);
  if (settled.length === 0) return;
  await projects.updateOne(
    { _id: projectId },
    { $pull: { autoVideoClips: { $in: settled } }, $set: { updatedAt: new Date() } },
  );
}
