"use client";

// Font and look picker for the whole caption track, shown above the transcript.
import type { CanvasSequence } from "@/model/canvas-sequence";
import { CAPTION_FONT_IDS, type CaptionFont, type SequenceLook } from "@/model/subtitle-look-id";
import { ART_LOOK_OPTIONS, CAPTION_FONTS } from "@/service/canvas/core/subtitle-look-styles";
import { SUBTITLE_LOOK_OPTIONS } from "@/app/app/canvas/nodes/ffmpeg-param-field-table";
import { captionFontFamily, SequenceCaptionText } from "./sequence-caption-text";

export const SEQUENCE_LOOK_OPTIONS = [...ART_LOOK_OPTIONS, ...SUBTITLE_LOOK_OPTIONS] as readonly (readonly [SequenceLook, string, string])[];

type Captions = NonNullable<CanvasSequence["tracks"]["captions"]>;

export function SequenceCaptionStylePicker({ seq, isZh, onChange }: {
  seq: CanvasSequence;
  isZh: boolean;
  onChange: (next: CanvasSequence) => void;
}) {
  const t = (zh: string, en: string) => (isZh ? zh : en);
  const captions = seq.tracks.captions;
  const look = captions?.look ?? "clean";
  const patch = (next: Partial<Captions>) =>
    onChange({ ...seq, tracks: { ...seq.tracks, captions: { look: "clean", position: "bottom", ...captions, ...next } } });
  const chip = (on: boolean) =>
    `cursor-pointer rounded-[8px] border px-1 py-1.5 text-[12px] ${on ? "border-[#c6f24b] bg-[#c6f24b]/10 text-[#c6f24b]" : "border-white/10 text-white/80 hover:bg-white/5"}`;
  const fonts: (CaptionFont | undefined)[] = [undefined, ...CAPTION_FONT_IDS];

  return (
    <details open className="rounded-[8px] border border-white/10 p-2 text-white/70">
      <summary className="cursor-pointer font-semibold text-white/85">{t("字幕字型與樣式", "Caption font & style")}</summary>
      <div role="group" aria-label={t("字型", "Font")} className="mt-2 grid grid-cols-2 gap-1">
        {fonts.map((font) => (
          <button key={font ?? "auto"} type="button" aria-pressed={captions?.font === font} className={chip(captions?.font === font)}
            style={{ fontFamily: font && captionFontFamily(font, true) }} onClick={() => patch({ font })}>
            {font ? t(CAPTION_FONTS[font][0], CAPTION_FONTS[font][1]) : t("跟隨樣式", "Match style")}
          </button>
        ))}
      </div>
      <div role="group" aria-label={t("樣式", "Style")} className="mt-2 grid max-h-[190px] grid-cols-3 gap-1 overflow-y-auto">
        {SEQUENCE_LOOK_OPTIONS.map(([id, zh, en]) => (
          <button key={id} type="button" aria-pressed={look === id} aria-label={t(zh, en)} onClick={() => patch({ look: id })}
            className={`cursor-pointer overflow-hidden rounded-[8px] border ${look === id ? "border-[#c6f24b]" : "border-white/10 hover:border-white/30"}`}>
            <span aria-hidden className="flex h-10 items-center justify-center bg-[#3a4250] text-center" style={{ containerType: "inline-size" }}>
              <SequenceCaptionText look={id} font={captions?.font} width={1080} height={1080} text={t("字", "Abc")} zoom={isZh ? 6 : 4.5} />
            </span>
            <span className="block truncate py-0.5 text-[10px]">{t(zh, en)}</span>
          </button>
        ))}
      </div>
    </details>
  );
}
