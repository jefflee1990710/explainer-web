"use client";

import { useEffect, useRef } from 'react';
import { PreviewMedia, type PreviewEditor } from './preview-media';
import { canvasMetrics } from '../workspace/local-metrics';
import { coversFrame, overlayAt, textMotionAt } from '@/service/canvas/core/sequence/variants';

// Local proxy preview follows the same placed timeline as FFmpeg, including overlapping clips.
import { pixels, focusAt } from '@/service/canvas/core/sequence/layout';
import type { Region } from '@/model/canvas-sequence';
import type { CanvasSequence } from "@/model/canvas-sequence";
import type { PlacedClip } from "@/service/canvas/core/sequence";
import type { SequenceSource } from "./use-sequence-sources";
import { previewEffects } from '@/service/canvas/core/sequence/effects';
import { sequenceFrameSize } from '@/service/canvas/core/sequence/timeline';
import { previewClipFrames } from "./sequence-preview-model";
import { SequencePreviewCaptions } from "./sequence-preview-captions";
import { useSequencePreview } from "./use-sequence-preview";

// Approximate UI insets (top, right, bottom, left). Never written to the edit.
export const SAFE_AREAS: Record<string, string> = {
  TikTok: '10% 18% 24% 6%',
  Reels: '14% 15% 25% 6%',
  Shorts: '10% 17% 20% 6%',
  YouTube: '5% 5% 12% 5%',
};

const TEXT_COLORS: Record<string, string> = {
  white: "#ffffff", yellow: "#ffd60a", black: "#000000", lime: "#c6f24b", red: "#ff4d4f",
};

export function SequencePreview(props: {
  seq: CanvasSequence;
  placed: readonly PlacedClip[];
  sources: Record<string, SequenceSource>;
  captionsText: string;
  captionTimings?: readonly import('@/model/canvas').CanvasCaptionCue[];
  totalSec: number;
  time: number;
  playing: boolean;
  onTime: (sec: number) => void;
  onStop: () => void;
  safeArea?: string;
  editor?: PreviewEditor;
}) {
  const { seq, placed, sources, captionsText, totalSec, time } = props;
  const media = useSequencePreview(props);
  const playbackRoot = useRef<HTMLDivElement>(null);
  const { onStop } = props;
  useEffect(() => {
    const root = playbackRoot.current;
    root?.addEventListener("canvas-playback-stop", onStop);
    return () => root?.removeEventListener("canvas-playback-stop", onStop);
  }, [onStop]);
  const frames = previewClipFrames(placed, Math.min(time, Math.max(0, totalSec - 0.001)));
  const [aw, ah] = seq.aspectRatio.split(":").map(Number);
  const { transform, regions } = previewEffects(seq.effects, time);
  const {width,height} = sequenceFrameSize(seq);
  const regionStyle = (r: Region) => {
    const box = pixels(r,width,height);
    return {left:`${box.x*100/width}%`,top:`${box.y*100/height}%`,width:`${box.w*100/width}%`,height:`${box.h*100/height}%`,objectFit:r.fit,objectPosition:r.fit==='cover'?`${r.fx}% ${r.fy}%`:'center'};
  };
  const bg = seq.background;
  const pixel = 100 / sequenceFrameSize(seq).width;
  return (
    <div onPointerDown={() => props.editor?.onSelect(null)} ref={playbackRoot} data-canvas-playback-group className="flex h-full items-center justify-center bg-black/60 p-2" style={{ containerType: 'size' }}>
      <div className="relative shrink-0 overflow-hidden rounded-md bg-black" style={{ width: `min(100cqw, ${100 * aw / ah}cqh)`, aspectRatio: `${aw} / ${ah}`, containerType: 'size' }}>
        <div className="absolute inset-0 origin-top-left overflow-hidden" style={{ transform, background: bg?.gradient ? `linear-gradient(${bg.color},${bg.gradient})` : bg?.color }}>
        {placed.map((p) => {
          const source = sources[p.clip.ref];
          const url = source?.previewUrl ?? source?.url;
          const frame = frames.find((f) => f.placed.clip.id === p.clip.id);
          const box = p.clip.region ? regionStyle(focusAt(p.clip.region,time-p.start)) : undefined;
          return url ? (
            <div key={p.clip.id} className="absolute inset-0" style={{visibility:frame?'visible':'hidden',opacity:frame?.opacity ?? 0, transform:frame?.transform,clipPath:frame?.clipPath}}>
            {bg?.blur && <video muted ref={media(`blur:${p.clip.id}`)} src={url} playsInline className="absolute inset-0 size-full scale-110 object-cover blur-[3cqw]"/>}
            <PreviewMedia editor={frame && frame.opacity > 0 ? props.editor : undefined} item={p.clip} style={box ?? {inset:0}}>
            <video onLoadedData={() => { if (frame) canvasMetrics.event('preview'); }} onPlaying={() => canvasMetrics.event('preview')} key={`${p.clip.id}:${url}`} ref={media(`clip:${p.clip.id}`)} src={url} crossOrigin="anonymous" playsInline preload="auto"
              className="pointer-events-none absolute inset-0 h-full w-full object-contain"
              style={{objectFit:box?.objectFit,objectPosition:box?.objectPosition}} />
            </PreviewMedia>
            </div>
          ) : null;
        })}
        {seq.tracks.overlay.filter((layer) => layer.kind !== "text").map((layer) => {
          const end = layer.endSec !== undefined && layer.endSec > layer.startSec ? layer.endSec : totalSec;
          const source = layer.ref ? sources[layer.ref] : undefined;
          const url = source?.previewUrl ?? source?.url;
          if (!url) return null;
          // End-exclusive windows prevent an old B-roll frame covering the next shot.
          const visible = (seq.speaker?.id!==layer.id || seq.speaker.cuts.some(c=>c.start<=time && time<c.end)) && time >= layer.startSec && time < end &&
            (layer.kind !== "video" || source?.durationSec === undefined || (time - layer.startSec)*(layer.speed ?? 1)+(layer.inSec ?? 0) < source.durationSec);
          // Match the render's cover crop for full-frame B-roll.
          const fullFrame = coversFrame(layer);
          const { x, y, scalePct, opacity, rotationDeg } = overlayAt(layer, time);
          // Override Tailwind's max-width:100% so the overscan also works in preview.
          const style = layer.region ? {...regionStyle(focusAt(layer.region,time)),opacity:visible?layer.opacity:0} : { maxWidth: 'none', transform: `rotate(${rotationDeg}deg)`, left: `${x}%`, top: `${y}%`, width: `${scalePct}%`, height: fullFrame ? `${scalePct}%` : undefined, objectFit: fullFrame ? "cover" as const : undefined, opacity: visible ? opacity : 0 };
          const mediaStyle = {objectFit:style.objectFit, objectPosition:'objectPosition' in style ? style.objectPosition : undefined,
            width:'100%',height:style.height ? '100%' : 'auto'};
          return <PreviewMedia key={layer.id} editor={visible && style.opacity > 0 ? props.editor : undefined} item={layer} style={style}>
            {layer.kind === 'image' ? (
              // eslint-disable-next-line @next/next/no-img-element -- remote canvas media
              <img src={url} alt="" className="pointer-events-none block" style={mediaStyle} />
            ) : (
              <video key={url} ref={media(`layer:${layer.id}`)} src={url} crossOrigin="anonymous" muted={seq.primaryAudio !== layer.id && seq.speaker?.id !== layer.id} playsInline preload="auto" className="pointer-events-none block" style={mediaStyle} />
            )}
          </PreviewMedia>;
        })}
        </div>
        {regions.map(({ id, kind, ...bounds }) => (
          <div aria-hidden key={id} className="pointer-events-none absolute" style={{
            ...bounds,
            backdropFilter: kind === 'blur' ? `blur(${16 * pixel}cqw)` : undefined,
            boxShadow: kind === 'spotlight' ? '0 0 0 100vmax rgb(0 0 0 / 60%)'
              : kind === 'callout' ? `inset 0 0 0 ${4 * pixel}cqw yellow` : undefined,
          }} />
        ))}
        {seq.tracks.overlay.filter((layer) => layer.kind === "text").map((layer) => {
          const end = layer.endSec ?? totalSec;
          if (time < layer.startSec || time >= end || !layer.text?.trim()) return null;
          const place = layer.position === "top" ? "top-[8%]" : layer.position === "center" ? "top-1/2 -translate-y-1/2" : "bottom-[8%]";
          const { opacity, offsetPct } = textMotionAt(layer, time, totalSec);
          return (
            <div key={layer.id} style={{ opacity, transform: `translateY(${offsetPct}cqh)` }} className={`pointer-events-none absolute inset-x-[4%] text-center ${place}`}>
              <span className="font-bold whitespace-pre-wrap" style={{ fontSize: `${layer.sizePct}cqmin`, color: TEXT_COLORS[layer.color] ?? "#fff", borderRadius:`${layer.radius ?? 0}cqh`, display:layer.boxColor ? "block" : undefined, background: layer.box ? layer.boxColor ?? "rgba(0,0,0,0.55)" : undefined, padding: layer.box ? "0.1em 0.35em" : undefined, textShadow: layer.box ? undefined : "0 0 0.15em #000, 0 0 0.15em #000" }}>{layer.text}</span>
            </div>
          );
        })}
        <SequencePreviewCaptions width={width} height={height} text={captionsText} timed={props.captionTimings} settings={seq.tracks.captions} time={time} totalSec={totalSec} />
        {props.safeArea && SAFE_AREAS[props.safeArea] ? (
          <div aria-hidden data-safe-area={props.safeArea} className="pointer-events-none absolute z-20 border border-dashed border-[#c6f24b]"
            style={{ inset: SAFE_AREAS[props.safeArea], boxShadow: '0 0 0 100vmax rgb(0 0 0 / 35%)' }} />
        ) : null}
        {seq.tracks.audio.map((item) => {
          const url = sources[item.ref]?.url;
          return url ? <audio key={`${item.id}:${url}`} ref={media(`audio:${item.id}`)} src={url} crossOrigin="anonymous" preload="auto" /> : null;
        })}
      </div>
    </div>
  );
}
