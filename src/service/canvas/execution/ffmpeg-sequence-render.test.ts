// Exercise actual FFmpeg frames and samples so mixed-timebase regressions cannot hide in argument snapshots.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import ffmpeg from "ffmpeg-static";
import { canvasSequenceSchema } from "@/model/canvas-sequence";
import { buildSequenceFfmpegArgs } from "./ffmpeg-sequence";

function run(dir: string, args: string[]): Buffer {
  assert.ok(ffmpeg, "The repository FFmpeg binary must be installed");
  const result = spawnSync(ffmpeg, ["-loglevel", "error", ...args], {
    cwd: dir,
    timeout: 60_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr?.toString());
  return result.stdout;
}

it("retains the full audio sample duration after reused cuts, a transition, and music mixing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "sequence-audio-timebase-"));
  try {
    run(dir, ["-y", "-f", "lavfi", "-i", "color=c=blue:s=160x90:r=24:d=2",
      "-f", "lavfi", "-i", "sine=frequency=880:sample_rate=48000:duration=2",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "source.mp4"]);
    run(dir, ["-y", "-f", "lavfi", "-i", "sine=frequency=220:sample_rate=48000:duration=1", "music.wav"]);
    for (const duck of [false, true]) {
      const sequence = canvasSequenceSchema.parse({
        aspectRatio: "16:9", resolution: "720p", fps: 24,
        tracks: {
          video: [
            { id: "left", ref: "v", outSec: 1 },
            { id: "right", ref: "v", inSec: 1, outSec: 2 },
            { id: "reused", ref: "v", outSec: 1, transitionIn: { effect: "fade", durationSec: 0.25 } },
          ],
          audio: [{ id: "music", ref: "m", loop: true, duck, gainDb: -12 }],
        },
      });
      const args = buildSequenceFfmpegArgs(sequence, {
        sources: {
          v: { file: "source.mp4", kind: "video", durationSec: 2, hasAudio: true },
          m: { file: "music.wav", kind: "audio", durationSec: 1 },
        },
        textFiles: {},
      }, "output.mp4");
      run(dir, args);
      // Decode the encoded AAC track to count real samples, independent of container duration.
      const pcm = run(dir, ["-i", "output.mp4", "-map", "0:a:0", "-ar", "48000", "-ac", "2", "-f", "s16le", "pipe:1"]);
      const seconds = pcm.length / (48_000 * 2 * 2);
      assert.ok(Math.abs(seconds - 2.75) < 0.05, `duck=${duck}: decoded audio is ${seconds}s, expected 2.75s`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
