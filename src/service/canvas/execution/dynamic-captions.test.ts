import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import ffmpeg from "ffmpeg-static";
import { cuesFromScribeWords, cuesToSrt } from "../core/captions";
import { burnSubtitleAss } from "./ffmpeg-edit";
import { resolveSubtitleFont } from "./edit-fonts";

test("libass honors real speech pauses and karaoke progress between adjacent Han words", async () => {
  const captionTimings = cuesFromScribeWords([
    { text: "明", start: 0, end: 0.2 }, { text: "明", start: 0.8, end: 1.2 },
  ]);
  const dir = await mkdtemp(join(tmpdir(), "dynamic-captions-"));
  const font = resolveSubtitleFont();
  assert.ok(ffmpeg && font);
  try {
    for (const subtitleMode of ["active-word", "karaoke"]) {
      const ass = burnSubtitleAss({ prompt: cuesToSrt(captionTimings), captionTimings,
        toolParams: { subtitleMode, subtitleActiveColor: "#FF0000" } },
        { videoFiles: [], hasAudioByVideo: [], targetWidth: 320, targetHeight: 180 });
      await writeFile(join(dir, "subs.ass"), ass);
      const result: import("node:child_process").SpawnSyncReturns<Buffer> = spawnSync(ffmpeg, ["-hide_banner", "-f", "lavfi", "-i", "color=black:s=320x180:d=1.2:r=10",
        "-vf", `subtitles=subs.ass:fontsdir=${font.directory}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"],
        { cwd: dir, timeout: 20000, maxBuffer: 3000000 });
      assert.equal(result.status, 0, result.stderr.toString());
      // Count red pixels in each half at 100, 700 and 1100 ms.
      const red = (frame: number) => {
        const counts = [0, 0];
        for (let i = 0; i < 320 * 180; i++) {
          const j = (frame * 320 * 180 + i) * 3;
          if (result.stdout[j] > result.stdout[j + 1] + 60) counts[Number(i % 320 >= 160)]++;
        }
        return counts.map(count => count > 10);
      };
      assert.deepEqual(red(1), [true, false]);
      assert.deepEqual(red(7), [subtitleMode === "karaoke", false]);
      assert.deepEqual(red(11), [subtitleMode === "karaoke", true]);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
