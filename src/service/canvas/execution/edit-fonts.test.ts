import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import ffmpeg from "ffmpeg-static";
import { cuesToAss } from "@/service/canvas/core/captions";
import { CAPTION_FONT_IDS } from "@/model/subtitle-look-id";
import { sequenceCaptionStyle } from "@/service/canvas/core/subtitle-look-styles";
import { prepareCaptionFont, resolveSubtitleFont } from "./edit-fonts";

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

test("every bundled caption font loads in libass and falls back for missing glyphs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "caption-font-"));
  try {
    for (const id of CAPTION_FONT_IDS.filter((f) => f !== "sans")) {
      const face = (await prepareCaptionFont(id, dir, resolveSubtitleFont()!))!;
      for (const ch of "嘅咗喺冇啲嚟哋佢嘢乜咁嗰睇攞搵啱㗎Aa") assert.ok(face.fallback.has(ch.codePointAt(0)!), `${id} ${ch}`);
      assert.ok(!face.fallback.has(0x9f98));
      const style = sequenceCaptionStyle("variety", id);
      const ass = cuesToAss([{ start: 0, end: 1, text: "你龘好" }], 540, 540, face.family, { style, fallback: face.fallback });
      assert.ok(ass.includes("你{\\fnNoto Sans CJK TC}龘{\\fn}好"));
      assert.match(ass, /Dialogue: 0,.*\\bord6/);
      assert.match(ass, /Dialogue: 1,/);
      await writeFile(join(dir, "c.ass"), ass);
      const result = spawnSync(ffmpeg!, ["-hide_banner", "-y", "-f", "lavfi", "-i", "color=black:s=540x540:d=1",
        "-vf", `subtitles=c.ass:fontsdir=${face.directory}`, "-frames:v", "1", "-f", "null", "-"], { cwd: dir, timeout: 20_000 });
      assert.equal(result.status, 0, result.stderr.toString());
      assert.match(result.stderr.toString(), new RegExp(`-> ${face.family.replace(" ", "")}`));
    }
    assert.equal(await prepareCaptionFont("sans", dir, resolveSubtitleFont()!), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
