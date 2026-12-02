"use client";

// Local proxy preview follows the same placed timeline as FFmpeg, including overlapping clips.
import type { CanvasSequence } from "@/model/canvas-sequence";
import type { PlacedClip } from "@/service/canvas/core/sequence";
import type { SequenceSource } from "./use-sequence-sources";
import { previewClipFrames } from "./sequence-preview-model";
import { SequencePreviewCaptions } from "./sequence-preview-captions";
import { useSequencePreview } from "./use-sequence-preview";

const TEXT_COLORS: Record<string, string> = {
  white: "#ffffff", yellow: "#ffd60a", black: "#000000", lime: "#c6f24b", red: "#ff4d4f",
};

export function SequencePreview(props: {
  seq: CanvasSequence;
  placed: readonly PlacedClip[];
  sources: Record<string, SequenceSource>;
  captionsText: string;
  totalSec: number;
  time: number;
  playing: boolean;
  onTime: (sec: number) => void;
  onStop: () => void;
}) {
  const { seq, placed, sources, captionsText, totalSec, time } = props;
  const media = useSequencePreview(props);
  const frames = previewClipFrames(placed, Math.min(time, Math.max(0, totalSec - 0.001)));
  const [aw, ah] = seq.aspectRatio.split(":").map(Number);
  return (
    <div className="flex h-full items-center justify-center bg-black/60 p-2">
      <div className="relative h-full max-w-full overflow-hidden rounded-md bg-black" style={{ aspectRatio: `${aw} / ${ah}`, containerType: "size" }}>
        {placed.map((p) => {
          const source = sources[p.clip.ref];
          const url = source?.previewUrl ?? source?.url;
          const frame = frames.find((f) => f.placed.clip.id === p.clip.id);
          return url ? (
            <video key={`${p.clip.id}:${url}`} ref={media(`clip:${p.clip.id}`)} src={url} crossOrigin="anonymous" playsInline preload="auto"
              className="pointer-events-none absolute inset-0 h-full w-full bg-black object-contain"
              style={{ visibility: frame ? "visible" : "hidden", opacity: frame?.opacity ?? 0, transform: frame?.transform, clipPath: frame?.clipPath }} />
          ) : null;
        })}
        {seq.tracks.overlay.filter((layer) => layer.kind !== "text").map((layer) => {
          const end = layer.endSec !== undefined && layer.endSec > layer.startSec ? layer.endSec : totalSec;
          const source = layer.ref ? sources[layer.ref] : undefined;
          const url = source?.previewUrl ?? source?.url;
          if (!url) return null;
          // End-exclusive windows prevent an old B-roll frame covering the next shot.
          const visible = time >= layer.startSec && time < end &&
            (layer.kind !== "video" || source?.durationSec === undefined || time - layer.startSec < source.durationSec);
          // Match the render's cover crop for full-frame B-roll.
          const fullFrame = layer.id.startsWith("broll-") && layer.x === 0 && layer.y === 0 && layer.scalePct === 100;
          const style = { left: `${layer.x}%`, top: `${layer.y}%`, width: `${layer.scalePct}%`, height: fullFrame ? "100%" : undefined, objectFit: fullFrame ? "cover" as const : undefined, opacity: visible ? layer.opacity : 0 };
          return layer.kind === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element -- remote canvas media
            <img key={layer.id} src={url} alt="" className="pointer-events-none absolute h-auto" style={style} />
          ) : (
            <video key={`${layer.id}:${url}`} ref={media(`layer:${layer.id}`)} src={url} muted playsInline preload="auto" className="pointer-events-none absolute h-auto" style={style} />
          );
        })}
        {seq.tracks.overlay.filter((layer) => layer.kind === "text").map((layer) => {
          const end = layer.endSec ?? totalSec;
          if (time < layer.startSec || time >= end || !layer.text?.trim()) return null;
          const place = layer.position === "top" ? "top-[6%]" : layer.position === "center" ? "top-1/2 -translate-y-1/2" : "bottom-[6%]";
          return (
            <div key={layer.id} className={`pointer-events-none absolute inset-x-[4%] text-center ${place}`}>
              <span className="font-bold whitespace-pre-wrap" style={{ fontSize: `${layer.sizePct}cqh`, color: TEXT_COLORS[layer.color] ?? "#fff", background: layer.box ? "rgba(0,0,0,0.55)" : undefined, padding: layer.box ? "0.1em 0.35em" : undefined, textShadow: layer.box ? undefined : "0 0 0.15em #000, 0 0 0.15em #000" }}>{layer.text}</span>
            </div>
          );
        })}
        <SequencePreviewCaptions text={captionsText} settings={seq.tracks.captions} time={time} totalSec={totalSec} />
        {seq.tracks.audio.map((item) => {
          const url = sources[item.ref]?.url;
          return url ? <audio key={`${item.id}:${url}`} ref={media(`audio:${item.id}`)} src={url} crossOrigin="anonymous" preload="auto" /> : null;
        })}
      </div>
    </div>
  );
}
