import assert from "node:assert/strict";
import { test } from "node:test";
import { clipStateFor, clipStillQuote, clipVideoQuote, frameRefundUsd, type ClipStageSource } from "./clip-stage";
import { chargedClipUsd, clipVideoCost, sceneImageCost } from "./production-plan";

const project: ClipStageSource = {
  status: "production", skillSlug: "talking-head-director", clips: [],
  styleIds: ["doodle", "realistic"],
  uploadedVoUrl: "project.mp3", uploadedVoDurationSeconds: 8.2,
  phaseA: { clips: [
    { clipNumber: 1, durationSeconds: 5 },
    { clipNumber: 2, durationSeconds: 5, skillSlug: "cartoon-explainer-video-director" },
    { clipNumber: 3, durationSeconds: 15, skillSlug: "paper-cutout-explainer-video-director" },
    { clipNumber: 4, durationSeconds: 15, skillSlug: "papercraft-diorama-director", styleId: "doodle" },
  ] },
};

test("mixed storyboard costs follow the dispatched SKU and refunds keep the original quote", () => {
  assert.deepEqual(clipStillQuote(project, 1), { resolution: "2k", chargedUsd: 0.135 });
  const paid = clipStillQuote(project, 2);
  assert.deepEqual(paid, { resolution: "2k", chargedUsd: 0.0907 });
  assert.deepEqual(clipStillQuote(project, 3), { resolution: "1k", chargedUsd: 0.0605 });
  assert.equal(sceneImageCost(project, [2, 3, 4]), 0.2117);
  assert.equal(frameRefundUsd({ ...project, styleIds: ["doodle"], frames: [
    { clipNumber: 2, position: "start", status: "failed", prompt: "", stillQuote: paid },
  ] }, 2, "start"), 0.0907);
});

test("Avatar quotes use matching upload seconds and a failed attempt refunds only its own debit", () => {
  assert.equal(clipVideoCost(project, 1), 0.81);
  assert.equal(clipStateFor(project, 1).videoCost, 0.81);
  assert.equal(clipVideoQuote(project, 1).durationSeconds, 9);
  assert.equal(clipVideoQuote(project, 2).durationSeconds, 5);
  const story = { ...project, skillSlug: "story-short-director", phaseA: { clips: [{ clipNumber: 1, durationSeconds: 15 }] } };
  assert.equal(clipVideoQuote(story, 1).durationSeconds, 10);
  assert.equal(clipVideoCost(story, 1), 2.34);
  const retry = { ...project, phaseA: { clips: [{ clipNumber: 1, durationSeconds: 5,
    uploadedVoUrl: "clip.mp3", uploadedVoDurationSeconds: 6.1 }] } };
  assert.equal(clipVideoCost(retry, 1), 0.63);
  assert.equal(chargedClipUsd({ durationSeconds: 7, chargedUsd: 0.81 }), 0.81);
  assert.equal(chargedClipUsd({ durationSeconds: 7, chargedUsd: 0 }), 0);
});
