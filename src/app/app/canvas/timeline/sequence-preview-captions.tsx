"use client";

// Shares SRT/plain-text parsing and ASS look settings with the render path.
import { useMemo } from "react";
import type { CanvasCaptionCue } from '@/model/canvas';
import { captionWordResolver, DEFAULT_ACTIVE_COLOR } from '@/service/canvas/core/dynamic-captions';
import type { CanvasSequence } from "@/model/canvas-sequence";
import { cuesFromSubtitleText } from "@/service/canvas/core/captions";
import { sequenceCaptionStyle } from "@/service/canvas/core/subtitle-look-styles";
import { assColor, SequenceCaptionText } from "./sequence-caption-text";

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

export function SequencePreviewCaptions({ text, settings, time, totalSec, timed, width = 1080, height = 1920 }: {
  width?: number;
  height?: number;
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
  const style = sequenceCaptionStyle(settings?.look ?? 'clean', settings?.font);
  const position = settings?.position === "top" ? "top-[8%]" : settings?.position === "middle" ? "top-1/2 -translate-y-1/2" : "bottom-[8%]";
  return (
    <div className={`pointer-events-none absolute text-center ${settings?.anchor ? 'w-[92%]' : `inset-x-[4%] ${position}`}`} style={settings?.anchor ? {left:`${settings.anchor.x}%`,top:`${settings.anchor.y}%`,transform:'translate(-50%,-50%)'}:undefined}>
      {active.map((cue, index) => (
        <SequenceCaptionText key={`${cue.start}-${index}`} look={settings?.look ?? 'clean'} font={settings?.font} width={width} height={height} text={cue.text}>
          {captionContent(cue, time, mode === 'karaoke', settings?.activeColor ?? DEFAULT_ACTIVE_COLOR, assColor(style.primary))}
        </SequenceCaptionText>
      ))}
    </div>
  );
}
