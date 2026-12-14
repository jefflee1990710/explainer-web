// Exercise actual FFmpeg frames and samples so mixed-timebase regressions cannot hide in argument snapshots.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import ffmpeg from "ffmpeg-static";
import { canvasSequenceSchema } from "@/model/canvas-sequence";
import { kenBurns } from '@/service/canvas/core/sequence/variants';
import { cuesToAss } from '@/service/canvas/core/captions';
import { animateSequenceText, buildSequenceFfmpegArgs } from "./ffmpeg-sequence";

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

it("renders moving, scaling and fading overlays at their local midpoint", async () => {
  const dir = await mkdtemp(join(tmpdir(), "sequence-motion-"));
  try {
    run(dir, ["-f", "lavfi", "-i", "color=black:s=160x160:r=24:d=2", "source.mp4"]);
    run(dir, ["-f", "lavfi", "-i", "color=white:s=80x80", "-frames:v", "1", "tile.png"]);
    const seq = canvasSequenceSchema.parse({ aspectRatio: "1:1", resolution: "720p", fps: 24, tracks: {
      video: [{ id: "v", ref: "v" }], overlay: [{ id: "o", kind: "image", ref: "i", startSec: 0.5, x: 0, y: 0, scalePct: 10,
        keyframes: [{ sec: 1, x: 80, y: 40, scalePct: 30, opacity: 0 }] }],
    } });
    run(dir, buildSequenceFfmpegArgs(seq, { sources: { v: { kind: "video", file: "source.mp4", durationSec: 2 }, i: { kind: "image", file: "tile.png" } }, textFiles: {} }, "output.mp4"));
    const frame = run(dir, ["-ss", "1", "-i", "output.mp4", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"]);
    const pixel = (x: number) => frame[200 * 720 + x]!;
    assert.ok(pixel(260) < 10 && pixel(410) > 110 && pixel(410) < 145 && pixel(450) < 10, `midpoint: ${[260,410,450].map(pixel)}`);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it('rotates about the moving center with eased scale and angle', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sequence-rotate-'));
  try {
    run(dir, ['-f','lavfi','-i','color=black:s=160x160:r=24:d=2','source.mp4']);
    run(dir, ['-f','lavfi','-i','color=white:s=160x80','-frames:v','1','tile.png']);
    const seq = canvasSequenceSchema.parse({ aspectRatio: '1:1', resolution: '720p', fps: 24, tracks: {
      video: [{ id: 'v', ref: 'v' }], overlay: [{ id: 'o', kind: 'image', ref: 'i', startSec: 0.5, x: 10, y: 30, scalePct: 30,
        keyframes: [{ sec: 1, x: 50, y: 30, scalePct: 70, opacity: 1, rotationDeg: 360, easing: 'ease-in' }] }],
    } });
    run(dir, buildSequenceFfmpegArgs(seq, { sources: { v: { kind: 'video', file: 'source.mp4', durationSec: 2 }, i: { kind: 'image', file: 'tile.png' } }, textFiles: {} }, 'out.mp4'));
    // At 25% progress the rotated rectangle is centered at (288,288), width 144 and height 288.
    const frame = run(dir, ['-ss','1','-i','out.mp4','-frames:v','1','-f','rawvideo','-pix_fmt','gray','pipe:1']);
    assert.ok(frame[160*720+288]! > 230 && frame[288*720+380]! < 10 && frame[288*720+288]! > 230);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it('pans a cover-cropped wide image without exposing the background', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sequence-pan-'));
  try {
    run(dir, ['-f','lavfi','-i','color=black:s=160x160:r=24:d=2','source.mp4']);
    run(dir, ['-f','lavfi','-i','color=white:s=320x160,drawbox=x=160:y=0:w=160:h=160:color=gray:t=fill','-frames:v','1','wide.png']);
    const seq = canvasSequenceSchema.parse({ aspectRatio: '1:1', resolution: '720p', fps: 24, tracks: {
      video: [{ id: 'v', ref: 'v' }], overlay: [{ id: 'o', kind: 'image', ref: 'i', ...kenBurns('pan-left', 1) }],
    } });
    run(dir, buildSequenceFfmpegArgs(seq, { sources: { v: { kind: 'video', file: 'source.mp4', durationSec: 2 }, i: { kind: 'image', file: 'wide.png' } }, textFiles: {} }, 'out.mp4'));
    // The vertical boundary starts at x=432 and moves 15.625% of 144px in the first quarter.
    for (const [time,edge] of [['0',432],['0.25',409],['1.5',288]] as const) {
      const frame = run(dir, ['-ss',time,'-i','out.mp4','-frames:v','1','-f','rawvideo','-pix_fmt','gray','pipe:1']);
      assert.ok(frame[0]! > 220 && frame.at(-1)! > 100);
      assert.ok(frame[360*720 + edge - 6]! > 220 && frame[360*720 + edge + 6]! < 160);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it('renders a rising title with a half-opacity entrance and a stable center', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sequence-title-'));
  try {
    run(dir, ['-f','lavfi','-i','color=black:s=160x160:r=30:d=2','source.mp4']);
    const seq = canvasSequenceSchema.parse({ aspectRatio: '1:1', resolution: '720p', fps: 30, tracks: {
      video: [{ id: 'v', ref: 'v' }], overlay: [{ id: 'title', kind: 'text', text: 'Title', position: 'center', startSec: 0.5, endSec: 1.5, textAnimation: 'rise' }],
    } });
    const ass = cuesToAss([{ start: 0.5, end: 1.5, text: 'Title' }], 720, 720, 'Arial', { alignment: 5 });
    await writeFile(join(dir, 'title.ass'), animateSequenceText(ass, seq.tracks.overlay[0]!, 2, 720, 720));
    run(dir, buildSequenceFfmpegArgs(seq, { sources: { v: { kind: 'video', file: 'source.mp4', durationSec: 2 } }, textFiles: { title: 'title.ass' } }, 'out.mp4'));
    const sample = (time: string) => {
      const frame = run(dir, ['-ss',time,'-i','out.mp4','-frames:v','1','-f','rawvideo','-pix_fmt','gray','pipe:1']);
      return { y: Math.floor(frame.findIndex(v => v > 60) / 720), peak: frame.reduce((a,b) => Math.max(a,b), 0) };
    };
    const start = sample('0.7'), mid = sample('1');
    assert.ok(start.peak > 100 && start.peak < 165 && mid.peak > 220);
    assert.ok(Math.abs(start.y - mid.y - 21.6) < 3);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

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
