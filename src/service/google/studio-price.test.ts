import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GOOGLE_STUDIO_NANO_BANANA,
  GOOGLE_STUDIO_NANO_BANANA_2,
  GOOGLE_STUDIO_NANO_BANANA_2_LITE,
  GOOGLE_STUDIO_NANO_BANANA_PRO,
  GOOGLE_STUDIO_OMNI_11,
  GOOGLE_STUDIO_OMNI_12,
  googleStudioImageUserUsd,
  googleStudioVideoUserUsd,
} from "@/service/google/studio-price";

const beforeSwitch = new Date("2026-11-22T00:00:00.000Z");
const afterSwitch = new Date("2026-12-03T00:00:00.000Z");

test("unpriced Google models cannot borrow Nano Banana or Omni pricing", () => {
  assert.throws(() => googleStudioImageUserUsd("google:unknown"), /no verified image price/);
  assert.throws(() => googleStudioVideoUserUsd("google:unknown"), /no verified video price/);
});

test("Gemini image models use the published Google still price plus 80 percent", () => {
  assert.equal(googleStudioImageUserUsd("gemini-nano-banana-3"), 0.0605);
  assert.equal(googleStudioImageUserUsd("google:gemini-nano-banana-3", { resolution: "2k" }), 0.0907);
  assert.equal(googleStudioImageUserUsd("google/gemini-nano-banana-3", { resolution: "4k" }), 0.2041);
  assert.equal(googleStudioImageUserUsd("gemini-nano-banana-2.1"), 0.0605);
  assert.equal(googleStudioImageUserUsd("google:gemini-nano-banana-2.1", { resolution: "2k" }), 0.0907);
  assert.equal(googleStudioImageUserUsd("google/gemini-nano-banana-2.1", { resolution: "4k" }), 0.2041);

  assert.equal(googleStudioImageUserUsd(GOOGLE_STUDIO_NANO_BANANA_2), 0.121);
  assert.equal(googleStudioImageUserUsd(GOOGLE_STUDIO_NANO_BANANA_2, { resolution: "2k" }), 0.1814);
  assert.equal(googleStudioImageUserUsd(GOOGLE_STUDIO_NANO_BANANA_2, { resolution: "4k" }), 0.2722);
  assert.equal(googleStudioImageUserUsd(GOOGLE_STUDIO_NANO_BANANA_2_LITE, { resolution: "4k" }), 0.0605);
  assert.equal(googleStudioImageUserUsd(GOOGLE_STUDIO_NANO_BANANA), 0.0702);
  assert.equal(googleStudioImageUserUsd(GOOGLE_STUDIO_NANO_BANANA_PRO), 0.2412);
  assert.equal(googleStudioImageUserUsd(GOOGLE_STUDIO_NANO_BANANA_PRO, { resolution: "2k" }), 0.2412);
  assert.equal(googleStudioImageUserUsd(GOOGLE_STUDIO_NANO_BANANA_PRO, { resolution: "4k" }), 0.432);
  assert.equal(
    googleStudioImageUserUsd(GOOGLE_STUDIO_NANO_BANANA_PRO, { resolution: "2k", referenceImages: 2 }),
    0.2452,
  );
});

test("Gemini Omni bills 720p tokens per second plus 80 percent", () => {
  // Round the per-second price before multiplying by duration.
  assert.equal(googleStudioVideoUserUsd(GOOGLE_STUDIO_OMNI_12, { now: beforeSwitch }), 1.251);
  assert.equal(googleStudioVideoUserUsd(GOOGLE_STUDIO_OMNI_12, { durationSeconds: 15, now: beforeSwitch }), 1.8765);
  assert.equal(googleStudioVideoUserUsd(GOOGLE_STUDIO_OMNI_12, { durationSeconds: 2, now: beforeSwitch }), 0.3753);
  assert.equal(googleStudioVideoUserUsd(GOOGLE_STUDIO_OMNI_11, { now: beforeSwitch }), 1.824);
  assert.equal(googleStudioVideoUserUsd(GOOGLE_STUDIO_OMNI_11, { now: afterSwitch }), 1.251);
});
