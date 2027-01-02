// CJK fonts libass draws for burned subtitles and the Text node (family + directory).

import { existsSync, readFileSync } from "node:fs";
import { mkdir, symlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { CaptionFont } from "@/model/subtitle-look-id";
import { CAPTION_FONTS } from "@/service/canvas/core/subtitle-look-styles";

export type SubtitleFont = { family: string; directory: string };

// Keep this a plain path. Webpack turns `new URL("./font.otf", import.meta.url)` into a non-file
// asset URL, and that throws while the server module loads.
const bundledFont = join(process.cwd(), "src/service/canvas/execution/fonts/NotoSansCJKtc-Regular.otf");
const SUBTITLE_FONTS: Array<SubtitleFont & { file?: string }> = [
  { family: "PingFang HK", directory: "/System/Library/Fonts" },
  { family: "Noto Sans CJK TC", directory: "/usr/share/fonts/opentype/noto" },
  { family: "Noto Sans CJK TC", directory: "/usr/share/fonts/noto-cjk" },
  { family: "Noto Sans CJK TC", directory: dirname(bundledFont), file: bundledFont },
];

export const MISSING_CJK_FONT = "燒錄中文字需要系統字型（PingFang 或 Noto Sans CJK）";

// The first installed CJK font libass can draw. Checked only when a job runs.
export function resolveSubtitleFont(exists: (path: string) => boolean = existsSync): SubtitleFont | null {
  return SUBTITLE_FONTS.find((font) => exists(font.file ?? font.directory)) ?? null;
}


const coverage = new Map<string, [number, number][]>();

// Code point ranges from the font's format 12 cmap, which every bundled caption font has.
function cmapRanges(file: string): [number, number][] {
  const buf = readFileSync(file);
  for (let i = 0; i < buf.readUInt16BE(4); i++) {
    const entry = 12 + i * 16;
    if (buf.toString("latin1", entry, entry + 4) !== "cmap") continue;
    const cmap = buf.readUInt32BE(entry + 8);
    for (let j = 0; j < buf.readUInt16BE(cmap + 2); j++) {
      const table = cmap + buf.readUInt32BE(cmap + 8 + j * 8);
      if (buf.readUInt16BE(table) !== 12) continue;
      return Array.from({ length: buf.readUInt32BE(table + 12) }, (_, g) => [buf.readUInt32BE(table + 16 + g * 12), buf.readUInt32BE(table + 20 + g * 12)]);
    }
  }
  return [];
}

// Links one chosen face and the default CJK face into a per-job fonts dir.
// Returns null for the default face or when the file is absent (Vercel functions omit these).
export async function prepareCaptionFont(font: CaptionFont, jobDir: string, fallback: SubtitleFont) {
  const file = join(dirname(bundledFont), "captions", `${font}.ttf`);
  if (font === "sans" || !existsSync(file)) return null;
  const directory = join(jobDir, "caption-fonts");
  await mkdir(directory, { recursive: true });
  const link = (target: string, name: string) => symlink(target, join(directory, name)).catch((e) => { if (e.code !== "EEXIST") throw e; });
  await link(file, `${font}.ttf`);
  const bundled = existsSync(bundledFont);
  if (bundled) await link(bundledFont, "fallback.otf");
  const ranges = coverage.get(file) ?? cmapRanges(file);
  coverage.set(file, ranges);
  return {
    family: CAPTION_FONTS[font][2],
    directory,
    fallback: {
      family: bundled ? "Noto Sans CJK TC" : fallback.family,
      has: (code: number) => ranges.some(([from, to]) => code >= from && code <= to),
    },
  };
}
