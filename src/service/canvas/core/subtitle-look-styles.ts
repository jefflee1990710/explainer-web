// Pure: ASS style per subtitle look (the same ids the reel captions use) and screen position.
// Colors are ASS &HAABBGGRR (alpha 00 = solid).

import { CAPTION_FONT_IDS, SEQUENCE_LOOK_IDS, type CaptionFont, type SequenceLook } from "@/model/subtitle-look-id";

// Bundled typefaces: [zh, en, ASS family, size factor]. Files live in execution/fonts/captions.
export const CAPTION_FONTS: Record<CaptionFont, readonly [zh: string, en: string, family: string, scale: number]> = {
  sans: ["標準黑體", "Sans", "", 1],
  heavy: ["特粗黑體", "Heavy Sans", "Scro Heavy", 1],
  serif: ["明體", "Serif", "Scro Serif", 1],
  round: ["圓體", "Rounded", "Scro Round", 1],
  hand: ["手寫體", "Handwritten", "Scro Hand", 1.1],
  pop: ["綜藝體", "Display", "Scro Pop", 1.2],
  pixel: ["像素體", "Pixel", "Scro Pixel", 1],
};

export const ART_LOOK_OPTIONS: readonly (readonly [SequenceLook, string, string])[] = [
  ["variety", "綜藝花字", "Variety"],
  ["candy", "糖果", "Candy"],
  ["glow", "光暈", "Glow"],
  ["retro3d", "復古立體", "Retro 3D"],
  ["cinema", "電影", "Cinema"],
  ["marker", "螢光標籤", "Highlighter"],
  ["arcade", "街機", "Arcade"],
  ["fire", "烈焰", "Blaze"],
];

// #RRGGBB to ASS &H00BBGGRR.
const ass = (hex: string) => `&H00${hex.slice(5)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();

export type SubtitleAssStyle = {
  primary: string;
  outline: string;
  back: string;
  bold: boolean;
  italic?: boolean;
  // 1 = outline + shadow, 3 = opaque box behind the text.
  borderStyle: 1 | 3;
  outlineWidth: number;
  shadow: number;
  // Font size relative to the default (shorter frame edge / 18).
  scale: number;
  spacing?: number;
  // Art looks only: sizes are in 1080p pixels and scale with the frame.
  art?: {
    font: CaptionFont;
    // A second, wider outline drawn behind the text; blur turns it into a glow.
    outer?: { color: string; width: number; blur?: number };
  };
};

function art(font: CaptionFont, fill: string, outline: string, outlineWidth: number, extra: Partial<SubtitleAssStyle> = {}, outer?: NonNullable<SubtitleAssStyle["art"]>["outer"]): SubtitleAssStyle {
  return { primary: ass(fill), outline: ass(outline), back: "&H00000000", bold: true, borderStyle: 1, outlineWidth, shadow: 0, scale: 1.25, ...extra, art: { font, outer } };
}

const STYLES: Record<SequenceLook, SubtitleAssStyle> = {
  clean: { primary: "&H00FFFFFF", outline: "&H00000000", back: "&H80000000", bold: true, borderStyle: 1, outlineWidth: 3, shadow: 0, scale: 1 },
  handwritten: { primary: "&H00FFFFFF", outline: "&H00303030", back: "&H00000000", bold: false, italic: true, borderStyle: 1, outlineWidth: 2, shadow: 1, scale: 1.05 },
  bold: { primary: "&H0000FFFF", outline: "&H00000000", back: "&H00000000", bold: true, borderStyle: 1, outlineWidth: 5, shadow: 2, scale: 1.2 },
  neon: { primary: "&H00FFFF66", outline: "&H00FF00CC", back: "&H00000000", bold: true, borderStyle: 1, outlineWidth: 4, shadow: 3, scale: 1.05 },
  comic: { primary: "&H0000E6FF", outline: "&H00000000", back: "&H00000000", bold: true, borderStyle: 1, outlineWidth: 6, shadow: 3, scale: 1.15 },
  chalk: { primary: "&H00F0F0F0", outline: "&H00404A2F", back: "&H00000000", bold: false, borderStyle: 1, outlineWidth: 2, shadow: 0, scale: 1 },
  gold: { primary: "&H0037AFD4", outline: "&H00103050", back: "&H00000000", bold: true, borderStyle: 1, outlineWidth: 3, shadow: 2, scale: 1.05 },
  typewriter: { primary: "&H00000000", outline: "&H00FFFFFF", back: "&H00F0F5FA", bold: false, borderStyle: 3, outlineWidth: 8, shadow: 0, scale: 0.95, spacing: 1 },
  graffiti: { primary: "&H005A28FF", outline: "&H00FFFFFF", back: "&H00000000", bold: true, borderStyle: 1, outlineWidth: 5, shadow: 2, scale: 1.2 },
  sticker: { primary: "&H00000000", outline: "&H00FFFFFF", back: "&H00FFFFFF", bold: true, borderStyle: 3, outlineWidth: 10, shadow: 0, scale: 1.05 },
  glitch: { primary: "&H00FFFF00", outline: "&H00FF00FF", back: "&H00000000", bold: true, borderStyle: 1, outlineWidth: 3, shadow: 4, scale: 1.05, spacing: 2 },
  brush: { primary: "&H00FFFFFF", outline: "&H001A1A1A", back: "&H00000000", bold: true, italic: true, borderStyle: 1, outlineWidth: 4, shadow: 2, scale: 1.1 },
  outline: { primary: "&H00000000", outline: "&H00FFFFFF", back: "&H00000000", bold: true, borderStyle: 1, outlineWidth: 4, shadow: 0, scale: 1.05 },
  variety: art("heavy", "#FFF200", "#E60012", 6, { scale: 1.4 }, { color: ass("#FFFFFF"), width: 12 }),
  candy: art("round", "#FFFFFF", "#FF5FA2", 6, {}, { color: ass("#7B3FE4"), width: 11 }),
  glow: art("round", "#FFFFFF", "#00C8FF", 3, {}, { color: ass("#0080FF"), width: 9, blur: 10 }),
  retro3d: art("pop", "#FFE14D", "#1B1464", 4, { back: ass("#FF3D7F"), shadow: 9, scale: 1.35 }),
  cinema: art("serif", "#F6E7C1", "#1A1208", 2, { back: "&H80000000", shadow: 3, scale: 1.1, spacing: 3 }),
  marker: art("heavy", "#111111", "#C6F24B", 12, { borderStyle: 3, scale: 1.15 }),
  arcade: art("pixel", "#7CFF6B", "#101820", 4, { back: ass("#FF2E88"), shadow: 6 }),
  fire: art("pop", "#FFF3B0", "#FF6A00", 5, { scale: 1.35 }, { color: ass("#B30000"), width: 11, blur: 3 }),
};

export const SUBTITLE_POSITIONS = ["bottom", "middle", "top"] as const;
export type SubtitlePosition = (typeof SUBTITLE_POSITIONS)[number];

export function subtitleAssStyle(look: unknown): SubtitleAssStyle {
  return SEQUENCE_LOOK_IDS.includes(look as SequenceLook) ? STYLES[look as SequenceLook] : STYLES.clean;
}

// The chosen typeface wins over the look's own; bundled faces carry a single weight.
export function sequenceCaptionStyle(look: unknown, font?: CaptionFont): SubtitleAssStyle & { font: CaptionFont } {
  const style = subtitleAssStyle(look);
  const face = font && CAPTION_FONT_IDS.includes(font) ? font : style.art?.font ?? "sans";
  if (face === "sans") return { ...style, font: face };
  return { ...style, font: face, bold: false, scale: style.scale * CAPTION_FONTS[face][3] };
}

// ASS numpad alignment: 2 bottom center, 5 middle center, 8 top center.
export function subtitleAlignment(position: unknown): 2 | 5 | 8 {
  return position === "top" ? 8 : position === "middle" ? 5 : 2;
}
