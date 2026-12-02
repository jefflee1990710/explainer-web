"use client";

// Shares SRT/plain-text parsing and ASS look settings with the render path.
import { useMemo } from "react";
import type { CanvasSequence } from "@/model/canvas-sequence";
import { cuesFromSubtitleText } from "@/service/canvas/core/captions";
import { subtitleAssStyle } from "@/service/canvas/core/subtitle-look-styles";

function assColor(value: string) {
  const hex = value.replace("&H", "").padStart(8, "0");
  return `rgba(${parseInt(hex.slice(6, 8), 16)},${parseInt(hex.slice(4, 6), 16)},${parseInt(hex.slice(2, 4), 16)},${1 - parseInt(hex.slice(0, 2), 16) / 255})`;
}

export function SequencePreviewCaptions({ text, settings, time, totalSec }: {
  text: string;
  settings: CanvasSequence["tracks"]["captions"];
  time: number;
  totalSec: number;
}) {
  const cues = useMemo(() => text.trim() ? cuesFromSubtitleText(text, totalSec) : [], [text, totalSec]);
  if (!settings) return null;
  const active = cues.filter((cue) => time >= cue.start && time < cue.end);
  if (!active.length) return null;
  const style = subtitleAssStyle(settings.look);
  const position = settings.position === "top" ? "top-[8%]" : settings.position === "middle" ? "top-1/2 -translate-y-1/2" : "bottom-[8%]";
  const outline = assColor(style.outline);
  return (
    <div className={`pointer-events-none absolute inset-x-[4%] text-center ${position}`}>
      {active.map((cue, index) => (
        <div key={`${cue.start}-${index}`} className="whitespace-pre-wrap break-words" style={{
          fontSize: `${100 / 18 * style.scale}cqh`,
          fontWeight: style.bold ? 700 : 400,
          fontStyle: style.italic ? "italic" : undefined,
          color: assColor(style.primary),
          letterSpacing: `${(style.spacing ?? 0) / 19.2}cqh`,
          lineHeight: 1.2,
        }}>
          <span style={{
            background: style.borderStyle === 3 ? outline : undefined,
            padding: style.borderStyle === 3 ? "0.1em 0.3em" : undefined,
            WebkitTextStroke: style.borderStyle === 1 ? `${style.outlineWidth / 19.2}cqh ${outline}` : undefined,
            paintOrder: "stroke fill",
            textShadow: style.shadow ? `${style.shadow / 19.2}cqh ${style.shadow / 19.2}cqh ${assColor(style.back)}` : undefined,
          }}>{cue.text}</span>
        </div>
      ))}
    </div>
  );
}
