"use client";

// Shares SRT/plain-text parsing and ASS look settings with the render path.
import { useMemo } from "react";
import type { CanvasCaptionCue } from '@/model/canvas';
import { captionWordResolver, DEFAULT_ACTIVE_COLOR } from '@/service/canvas/core/dynamic-captions';
import type { CanvasSequence } from "@/model/canvas-sequence";
import { cuesFromSubtitleText } from "@/service/canvas/core/captions";
import { subtitleAssStyle } from "@/service/canvas/core/subtitle-look-styles";

function assColor(value: string) {
  const hex = value.replace("&H", "").padStart(8, "0");
  return `rgba(${parseInt(hex.slice(6, 8), 16)},${parseInt(hex.slice(4, 6), 16)},${parseInt(hex.slice(2, 4), 16)},${1 - parseInt(hex.slice(0, 2), 16) / 255})`;
}

// Keep the complete line laid out while the karaoke fill advances through one word.
function captionContent(cue: CanvasCaptionCue, time: number, karaoke: boolean, color: string, base: string) {
  const { words, text } = cue;
  if (!words?.length) return text;
  const word = words.find(w => time < w.end);
  if (!word) return karaoke ? <span style={{ color }}>{text}</span> : text;
  const before = text.slice(0, word.from);
  const prefix = karaoke && before ? <span style={{ color }}>{before}</span> : before;
  if (time < word.start) return <>{prefix}{text.slice(word.from)}</>;
  const progress = Math.round(100 * (time - word.start) / (word.end - word.start));
  const fill = karaoke ? {
    backgroundImage: `linear-gradient(to right, ${color} ${progress}%, ${base} ${progress}%)`,
    backgroundClip: 'text', WebkitBackgroundClip: 'text', color: 'transparent',
  } : { color };
  return <>{prefix}<span style={fill}>{text.slice(word.from, word.to)}</span>{text.slice(word.to)}</>;
}

export function SequencePreviewCaptions({ text, settings, time, totalSec, timed }: {
  text: string;
  timed?: readonly CanvasCaptionCue[];
  settings: CanvasSequence["tracks"]["captions"];
  time: number;
  totalSec: number;
}) {
  const mode = settings?.mode;
  const cues = useMemo(() => {
    if (!text.trim()) return [];
    const resolve = captionWordResolver(mode, timed);
    return cuesFromSubtitleText(text, totalSec).map(cue => ({ ...cue, words: resolve(cue) }));
  }, [text, totalSec, mode, timed]);
  const active = cues.filter((cue) => time >= cue.start && time < cue.end);
  if (!active.length) return null;
  const style = subtitleAssStyle(settings?.look ?? 'clean');
  const position = settings?.position === "top" ? "top-[8%]" : settings?.position === "middle" ? "top-1/2 -translate-y-1/2" : "bottom-[8%]";
  const outline = assColor(style.outline);
  return (
    <div className={`pointer-events-none absolute text-center ${settings?.anchor ? 'w-[92%]' : `inset-x-[4%] ${position}`}`} style={settings?.anchor ? {left:`${settings.anchor.x}%`,top:`${settings.anchor.y}%`,transform:'translate(-50%,-50%)'}:undefined}>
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
          }}>{captionContent(cue, time, mode === 'karaoke', settings?.activeColor ?? DEFAULT_ACTIVE_COLOR, assColor(style.primary))}</span>
        </div>
      ))}
    </div>
  );
}
