// CJK fonts libass draws for burned subtitles and the Text node (family + directory).

import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

export type SubtitleFont = { family: string; directory: string };

// OFL font shipped with the worker. Vercel and Vast images do not include PingFang or Noto.
const bundledFont = fileURLToPath(new URL("./fonts/NotoSansCJKtc-Regular.otf", import.meta.url));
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

