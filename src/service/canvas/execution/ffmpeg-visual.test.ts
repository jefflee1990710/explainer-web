import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { VISUAL_FIELDS } from "@/app/app/canvas/nodes/ffmpeg-visual-fields";
import { VISUAL_MODELS } from "../catalog/ffmpeg-visual-models";
import { resolveFfmpegBinary } from "@/service/ffmpeg/video-encoder";
import { buildVisualArgs } from "./ffmpeg-visual";

const local = { videoFiles: ["input.mp4"], hasAudioByVideo: [false] };
test("visual controls match the assistant allowlist and reject invalid windows", () => {
  assert.equal(buildVisualArgs("ffmpeg:other", {}, local, "out.mp4"), null);
  for (const { id, toolParams } of VISUAL_MODELS) {
    const fields = VISUAL_FIELDS[id];
    assert.deepEqual(fields.map(f => f.key).sort(), toolParams?.map(p => p.key).sort());
    for (const spec of toolParams ?? []) {
      const field = fields.find(f => f.key === spec.key)!;
      if (spec.kind === "enum") assert.deepEqual(field.options?.map(o => o[0]), spec.values);
      if (spec.kind === "number") assert.deepEqual([field.min, field.max], [spec.min, spec.max]);
    }
    assert.throws(() => buildVisualArgs(id, { ffmpegStartSec: 3, ffmpegEndSec: 2 }, local, "out.mp4"));
  }
});

const ffmpeg = (...args: string[]) => execFileSync(resolveFfmpegBinary(), ["-loglevel", "error", ...args], { timeout: 15000 });
test("render visual presets with real FFmpeg and verify timing, motion, region and audio", t => {
  const dir = mkdtempSync(join(tmpdir(), "visual-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "source.mp4");
  const out = join(dir, "out.mp4");
  // Alternating stripes reveal blur; a black left margin makes camera moves measurable.
  ffmpeg("-f", "lavfi", "-i", "color=white:s=160x96:r=10:d=1,drawgrid=w=8:h=0:t=3:c=black,drawbox=w=32:h=ih:t=fill:c=black",
    "-f", "lavfi", "-i", "sine=duration=1", "-c:v", "libx264", "-c:a", "aac", source);
  function render(model: string, params: Record<string, unknown>) {
    const args = buildVisualArgs(`ffmpeg:${model}`, { toolParams: { ffmpegStartSec: 0.1, ffmpegEndSec: 0.9, ...params } },
      { videoFiles: [source], hasAudioByVideo: [true] }, out)!;
    ffmpeg(...args);
    const frames = ffmpeg("-i", out, "-map", "0:v", "-pix_fmt", "gray", "-f", "rawvideo", "-", "-map", "0:a", "-f", "null", "-");
    assert.equal(frames.length, 160 * 96 * 10);
    return (n: number, x: number, y = 48) => frames[n * 160 * 96 + y * 160 + x];
  }
  for (const ffmpegBlurMode of ["blur", "mosaic"]) {
    const pixel = render("blur", { ffmpegBlurMode, ffmpegMove: true, ffmpegXPct: 30, ffmpegEndXPct: 70, ffmpegWidthPct: 20 });
    assert.ok(pixel(0, 49) < 30 && pixel(1, 49) > 70 && pixel(8, 49) < 30);
    assert.ok(pixel(1, 105) < 30 && pixel(8, 105) > 70 && pixel(9, 105) < 30);
  }
  for (const ffmpegCalloutStyle of ["spotlight", "box", "arrow", "underline"]) {
    const pixel = render("callout", { ffmpegCalloutStyle, ffmpegWidthPct: 50, ffmpegHeightPct: 50 });
    assert.ok(pixel(0, 45) > 220 && pixel(9, 45) > 220);
    if (ffmpegCalloutStyle === "spotlight") assert.ok(pixel(5, 37) < 150 && pixel(5, 85) > 220);
    else assert.ok(pixel(5, 81, ffmpegCalloutStyle === "arrow" ? 48 : 70) > 120, ffmpegCalloutStyle);
  }
  for (const ffmpegMotionPreset of ["punch", "zoom-in", "zoom-out", "pan-left", "pan-right", "pan-up", "pan-down"]) {
    const pixel = render("motion", { ffmpegMotionPreset, ffmpegZoomPct: 200 });
    assert.ok(pixel(0, 10) < 20 && pixel(9, 10) < 20);
    const bright = (n: number) => Array.from({ length: 24 }, (_, x) => pixel(n, x)).some(v => v > 170);
    if (ffmpegMotionPreset === "pan-right" || ffmpegMotionPreset === "zoom-in") assert.ok(!bright(1) && bright(8));
    else if (ffmpegMotionPreset === "pan-left" || ffmpegMotionPreset === "zoom-out") assert.ok(bright(1) && !bright(8));
    else assert.ok(bright(5), ffmpegMotionPreset);
  }
});
