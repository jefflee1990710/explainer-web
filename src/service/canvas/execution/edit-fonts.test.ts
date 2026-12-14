import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import ffmpeg from "ffmpeg-static";
import { cuesToAss } from "@/service/canvas/core/captions";
import { resolveSubtitleFont } from "./edit-fonts";

test("ships Noto Sans CJK TC for machines without PingFang or a system Noto font", async () => {
  const font = resolveSubtitleFont((path) => path.endsWith("NotoSansCJKtc-Regular.otf"));
  assert.equal(font?.family, "Noto Sans CJK TC");
  assert.ok(ffmpeg);
  const dir = await mkdtemp(join(tmpdir(), "cjk-font-"));
  try {
    await writeFile(join(dir, "c.ass"), cuesToAss([{ start: 0, end: 1, text: "燒錄" }], 320, 180, font!.family));
    const result = spawnSync(ffmpeg, ["-hide_banner", "-y", "-f", "lavfi", "-i", "color=black:s=320x180:d=1",
      "-vf", `subtitles=c.ass:fontsdir=${font!.directory}`, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"],
      { cwd: dir, timeout: 20_000 });
    assert.equal(result.status, 0, result.stderr.toString());
    assert.match(result.stderr.toString(), /NotoSansCJKtc-Regular/);
    const bright = [...result.stdout].filter((value) => value > 40).length;
    assert.ok(bright > 30, String(bright));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
