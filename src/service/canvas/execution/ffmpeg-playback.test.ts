import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import ffmpeg from "ffmpeg-static";
import { PLAYBACK_FIELDS } from "@/app/app/canvas/nodes/ffmpeg-playback-fields";
import { PLAYBACK_MODELS } from "../catalog/ffmpeg-playback-models";
import { buildPlaybackArgs } from "./ffmpeg-playback";

it("exposes matching agent and editor controls for each playback mode", () => {
  for (const model of PLAYBACK_MODELS) {
    const fields = PLAYBACK_FIELDS[model.id]!;
    assert.deepEqual(fields.map((field) => field.key), model.toolParams?.map((spec) => spec.key));
  }
  const visible = (ffmpegLoopMode?: string) => PLAYBACK_FIELDS["ffmpeg:loop"]!
    .filter((field) => !field.show || field.show({ ffmpegLoopMode })).map((field) => field.key);
  assert.deepEqual(visible(), ["ffmpegLoopMode", "ffmpegLoopCount"]);
  assert.deepEqual(visible("target"), ["ffmpegLoopMode", "ffmpegLoopTargetSec"]);
  assert.deepEqual(visible("boomerang"), ["ffmpegLoopMode"]);
});

const input = { videoFiles: ["in.mp4"], hasAudioByVideo: [true], durationsSec: [1], targetWidth: 64, targetHeight: 64 };
const loop = (toolParams: Record<string, unknown>, local = input) =>
  buildPlaybackArgs("ffmpeg:loop", { toolParams }, local, "out.mp4")!;

it("rejects excessive playback and missing probe data before encoding", () => {
  assert.equal(buildPlaybackArgs("ffmpeg:other", {}, input, "out.mp4"), null);
  assert.throws(() => loop({}, { ...input, durationsSec: [] }));
  assert.throws(() => loop({ ffmpegLoopCount: 1.5 }));
  assert.throws(() => loop({ ffmpegLoopCount: 21 }));
  assert.throws(() => loop({ ffmpegLoopCount: 20 }, { ...input, durationsSec: [31] }));
  assert.throws(() => loop({ ffmpegLoopMode: "target", ffmpegLoopTargetSec: 601 }));
  assert.throws(() => loop({ ffmpegLoopMode: "target", ffmpegLoopTargetSec: 600 }, { ...input, durationsSec: [0.1] }));
  for (const overrides of [{ targetWidth: 0 }, { durationsSec: [16] }, { targetWidth: 3840, targetHeight: 2160, durationsSec: [5] }]) {
    assert.throws(() => loop({ ffmpegLoopMode: "boomerang" }, { ...input, ...overrides }));
  }
  assert.throws(() => buildPlaybackArgs("ffmpeg:audio-enhance", {}, { ...input, hasAudioByVideo: [false] }, "out.mp4"));
});

function run(cwd: string, args: string[]) {
  assert.ok(ffmpeg);
  const result = spawnSync(ffmpeg, ["-v", "error", "-y", ...args], { cwd, timeout: 15000 });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr.toString());
  return result.stdout;
}

it("repeats, cuts and reverses both streams together and handles silent input", async () => {
  const dir = await mkdtemp(join(tmpdir(), "playback-"));
  try {
    // A tone accompanies the white first half. The black second half has no audio packets.
    run(dir, ["-f", "lavfi", "-i", "color=white:s=64x64:r=30:d=1,drawbox=color=black:t=fill:enable='gte(t,0.5)'",
      "-f", "lavfi", "-i", "sine=d=0.5:r=48000", "in.mp4"]);
    for (const [params, expected, seconds] of [
      [{ ffmpegLoopCount: 3 }, "101010", 3],
      [{ ffmpegLoopMode: "target", ffmpegLoopTargetSec: 2.25 }, "10101", 2.25],
      [{ ffmpegLoopMode: "boomerang" }, "1001", 2],
    ] as const) {
      run(dir, loop(params));
      const frames = run(dir, ["-i", "out.mp4", "-vf", "fps=30,scale=1:1", "-f", "rawvideo", "-pix_fmt", "gray", "-"]);
      const pcm = run(dir, ["-i", "out.mp4", "-ar", "8000", "-ac", "1", "-f", "s16le", "-"]);
      assert.ok(Math.abs(frames.length / 30 - seconds) < 0.04, `${frames.length} frames`);
      assert.ok(Math.abs(pcm.length / 16000 - seconds) < 0.04, `${pcm.length} bytes`);
      [...expected].forEach((bit, i) => {
        assert.equal(frames[15 * i + 4]! > 128, bit === "1", `picture ${i}`);
        assert.equal(pcm.subarray(i * 8000 + 1600, i * 8000 + 3200).some(Boolean), bit === "1", `sound ${i}`);
      });
    }
    run(dir, ["-i", "in.mp4", "-an", "-c:v", "copy", "silent.mp4"]);
    run(dir, loop({ ffmpegLoopMode: "boomerang" }, { ...input, videoFiles: ["silent.mp4"], hasAudioByVideo: [false] }));
    const filters = new Set<string>();
    for (const ffmpegVoicePreset of ["natural", "clear", "podcast"]) {
      const args = buildPlaybackArgs("ffmpeg:audio-enhance", { toolParams: { ffmpegVoicePreset } }, input, "enhanced.mp4")!;
      const filter = args[args.indexOf("-af") + 1]!;
      assert.match(filter, /afftdn=.*equalizer=.*acompressor=.*loudnorm=/);
      filters.add(filter);
      run(dir, args);
      assert.ok(run(dir, ["-i", "enhanced.mp4", "-f", "s16le", "-"]).some(Boolean));
    }
    assert.equal(filters.size, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
