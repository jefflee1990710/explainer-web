import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canvasSequenceSchema, sequenceAudioSchema } from "@/model/canvas-sequence";
import { placeClips } from "@/service/canvas/core/sequence";
import { previewAudioFrame, previewClipFrames, previewDuckGain, syncPreviewMedia, type PreviewMedia } from "./sequence-preview-model";

const sequence = canvasSequenceSchema.parse({ tracks: { video: [
  { id: "first", ref: "a", inSec: 2, outSec: 10, speed: 2 },
  { id: "second", ref: "b", outSec: 4, transitionIn: { effect: "fade", durationSec: 1 } },
  { id: "third", ref: "a", inSec: 3, outSec: 5 },
] } });
const placed = placeClips(sequence, { a: 10, b: 4 });

function fakeMedia(overrides: Partial<PreviewMedia> = {}) {
  let plays = 0;
  let pauses = 0;
  const media: { -readonly [Key in keyof PreviewMedia]: PreviewMedia[Key] } = {
    currentTime: 0, duration: 10, readyState: 4, paused: true, playbackRate: 1, seeking: false,
    play: async () => { plays++; media.paused = false; },
    pause: () => { pauses++; media.paused = true; },
    ...overrides,
  };
  return { media, plays: () => plays, pauses: () => pauses };
}

describe("sequence proxy preview", () => {
  it("keeps both sources in an overlap with source trim, speed and linear acrossfade", () => {
    const frames = previewClipFrames(placed, 3.25);
    assert.deepEqual(frames.map((f) => [f.placed.clip.id, f.local, f.gain, f.opacity]), [
      ["first", 8.5, 0.75, 1], ["second", 0.25, 0.25, 0.25],
    ]);
    assert.deepEqual(previewClipFrames(placed, 4).map((f) => f.placed.clip.id), ["second"]);
  });

  it("seeks backwards or across cuts without depending on a previous clip index", () => {
    assert.deepEqual(previewClipFrames(placed, 7).map((f) => [f.placed.clip.id, f.local]), [["third", 3]]);
    assert.deepEqual(previewClipFrames(placed, 0.5).map((f) => [f.placed.clip.id, f.local]), [["first", 3]]);
    assert.equal(previewClipFrames(placed, 9).length, 0);
  });

  it("previews each directional transition and mute independently of picture opacity", () => {
    for (const effect of ["wipeleft", "wiperight", "slideleft", "slideright", "dissolve"] as const) {
      const seq = structuredClone(sequence);
      seq.tracks.video[1]!.transitionIn!.effect = effect;
      seq.tracks.video[1]!.muted = true;
      const frames = previewClipFrames(placeClips(seq, { a: 10, b: 4 }), 3.5);
      assert.equal(frames[1]!.gain, 0);
      if (effect.startsWith("wipe")) assert.match(frames[1]!.clipPath!, /50%/);
      if (effect.startsWith("slide")) {
        assert.match(frames[0]!.transform!, /50%/);
        assert.match(frames[1]!.transform!, /50%/);
      }
      if (effect === "dissolve") assert.equal(frames[1]!.opacity, 0.5);
    }
  });

  it("applies positive dB gain and overlapping fade envelopes within the item window", () => {
    const item = sequenceAudioSchema.parse({ id: "music", ref: "m", startSec: 2, inSec: 1, outSec: 5, gainDb: 6, fadeInSec: 3, fadeOutSec: 3 });
    const middle = previewAudioFrame(item, 8, 10, 4);
    assert.ok(Math.abs(middle.gain - Math.pow(10, 6 / 20) * 4 / 9) < 1e-9);
    assert.equal(previewAudioFrame(item, 8, 10, 1).active, false);
    assert.equal(previewAudioFrame(item, 8, 10, 6).gain, 0);
  });

  it("loops the whole input after the initial trim just like stream_loop then atrim", () => {
    const item = sequenceAudioSchema.parse({ id: "music", ref: "m", startSec: 1, inSec: 3, loop: true });
    assert.equal(previewAudioFrame(item, 5, 20, 2).local, 4);
    assert.equal(previewAudioFrame(item, 5, 20, 3.5).local, 0.5);
    assert.equal(previewAudioFrame(item, 5, 20, 20).active, false);
  });

  it("forces small playing seeks, corrects drift and pauses inactive media", () => {
    const fake = fakeMedia({ currentTime: 2 });
    syncPreviewMedia(fake.media, true, 2.04, true, 2, true);
    assert.equal(fake.media.currentTime, 2.04);
    assert.equal(fake.media.playbackRate, 2);
    assert.equal(fake.plays(), 1);
    syncPreviewMedia(fake.media, true, 2.08, true);
    assert.equal(fake.media.currentTime, 2.04);
    syncPreviewMedia(fake.media, true, 4, true);
    assert.equal(fake.media.currentTime, 4);
    syncPreviewMedia(fake.media, false, 0, true);
    assert.equal(fake.pauses(), 1);
  });

  it("retries metadata loading and clamps paused seeks to the source", () => {
    const fake = fakeMedia({ readyState: 0 });
    syncPreviewMedia(fake.media, true, 3, false, 1, true);
    assert.equal(fake.media.currentTime, 0);
    fake.media.readyState = 4;
    syncPreviewMedia(fake.media, true, 3, false, 1, true);
    assert.equal(fake.media.currentTime, 3);
    syncPreviewMedia(fake.media, true, 100, false, 1, true);
    assert.equal(fake.media.currentTime, 9.999);
  });

  it("ducks measured speech rapidly and releases over silence instead of ducking muted clips", () => {
    assert.equal(previewDuckGain(0, 1, 0.02), 1);
    const ducked = previewDuckGain(0.3, 1, 0.02);
    assert.ok(ducked < 0.5);
    const released = previewDuckGain(0, ducked, 0.02);
    assert.ok(released > ducked && released < 0.6);
    assert.ok(previewDuckGain(0, ducked, 2) > 0.99);
  });
});
