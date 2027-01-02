// Client-safe ids. Do not import Mongo or the project document from this file.
export const SUBTITLE_LOOK_IDS = [
  "handwritten",
  "clean",
  "bold",
  "neon",
  "comic",
  "chalk",
  "gold",
  "typewriter",
  "graffiti",
  "sticker",
  "glitch",
  "brush",
  "outline",
] as const;

export type SubtitleLook = (typeof SUBTITLE_LOOK_IDS)[number];

// Art looks exist only on the Sequence timeline; director lettering keeps the ids above.
export const SEQUENCE_ART_LOOK_IDS = ["variety", "candy", "glow", "retro3d", "cinema", "marker", "arcade", "fire"] as const;
export const SEQUENCE_LOOK_IDS = [...SUBTITLE_LOOK_IDS, ...SEQUENCE_ART_LOOK_IDS] as const;
export type SequenceLook = (typeof SEQUENCE_LOOK_IDS)[number];

// "sans" is the renderer's default CJK face; the rest are bundled files.
export const CAPTION_FONT_IDS = ["sans", "heavy", "serif", "round", "hand", "pop", "pixel"] as const;
export type CaptionFont = (typeof CAPTION_FONT_IDS)[number];
