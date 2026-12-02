import assert from "node:assert/strict";
import { test } from "node:test";
import { trackSourceTime, trackThumbnailTimes, trackWaveformBars } from "./sequence-track-sampling";

test("thumbnails use the trimmed source window and playback speed", () => {
  assert.deepEqual(trackThumbnailTimes({ inSec: 10, outSec: 18, durationSec: 4, speed: 2 }, 4), [11, 13, 15, 17]);
  assert.deepEqual(trackThumbnailTimes({ inSec: 2, outSec: 4, durationSec: 4, speed: 0.5 }, 2), [2.5, 3.5]);
  assert.equal(trackSourceTime({ inSec: 3, outSec: 5, durationSec: 4, loop: true }, 3), 4);
});

test("waveforms aggregate the full sped-up interval including short transients", () => {
  const summary = { durationSec: 8, peaks: Float32Array.from([0, 0, 0.2, 0.9, 0.4, 0.1, 0, 0]) };
  const bars = trackWaveformBars(summary, { inSec: 2, outSec: 6, durationSec: 2, speed: 2 }, 2);
  assert.ok(Math.abs(bars[0] - 0.9) < 0.0001);
  assert.ok(Math.abs(bars[1] - 0.4) < 0.0001);
});

test("loop bars include both sides of a wrap and support several cycles per bar", () => {
  const summary = { durationSec: 6, peaks: Float32Array.from([0, 0, 0.9, 0.2, 0.1, 0]) };
  const window = { inSec: 2, outSec: 5, durationSec: 8, loop: true };
  const bars = trackWaveformBars(summary, window, 4);
  assert.ok(Math.abs(bars[0] - 0.9) < 0.0001);
  assert.ok(Math.abs(bars[1] - 0.9) < 0.0001);
  assert.ok(Math.abs(bars[2] - 0.2) < 0.0001);
  assert.ok(Math.abs(bars[3] - 0.9) < 0.0001);
  assert.ok(trackWaveformBars(summary, { ...window, durationSec: 12 }, 1)[0] > 0.89);
});

test("empty or unavailable source ranges degrade to zero amplitude", () => {
  const summary = { durationSec: 4, peaks: Float32Array.from([1, 1, 1, 1]) };
  assert.deepEqual(trackWaveformBars(summary, { inSec: 2, outSec: 2, durationSec: 1 }, 3), [0, 0, 0]);
  assert.deepEqual(trackWaveformBars(summary, { inSec: 7, outSec: 8, durationSec: 1 }, 2), [0, 0]);
});
