"use client";

import { useEffect, useRef, useState } from "react";
import { loadTrackThumbnails, loadTrackWaveform } from "./sequence-track-media-cache";
import { trackThumbnailTimes, trackWaveformBars, type TrackMediaWindow, type TrackWaveform } from "./sequence-track-sampling";

type TrackMediaProps = TrackMediaWindow & {
  url?: string;
  kind: "video" | "audio" | "image";
  sourceDurationSec?: number;
  width: number;
  muted?: boolean;
};

// Decorative media stays pointer-transparent so trim and drag gestures reach the track.
export function SequenceTrackMedia(props: TrackMediaProps) {
  const { url, kind, inSec, outSec, durationSec, speed = 1, loop = false, sourceDurationSec, width, muted } = props;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [frames, setFrames] = useState<{ key: string; images: string[] } | null>(null);
  const [waveform, setWaveform] = useState<{ url: string; summary: TrackWaveform } | null>(null);
  const count = Math.min(12, Math.max(1, Math.ceil(width / 64)));
  const frameKey = JSON.stringify([url, inSec, outSec, durationSec, speed, loop, count]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "120px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !url || kind !== "video" || durationSec <= 0) return;
    let cancelled = false;
    // Coalesce trim/zoom pointer updates before scheduling expensive video seeks.
    const timer = setTimeout(() => {
      const times = trackThumbnailTimes({ inSec, outSec, durationSec, speed, loop }, count);
      void loadTrackThumbnails(url, times).then((images) => {
        if (!cancelled) setFrames(images ? { key: frameKey, images } : null);
      });
    }, 180);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [visible, url, kind, inSec, outSec, durationSec, speed, loop, count, frameKey]);

  useEffect(() => {
    if (!visible || !url || kind === "image") return;
    let cancelled = false;
    void loadTrackWaveform(url, sourceDurationSec).then((summary) => {
      if (!cancelled) setWaveform(summary ? { url, summary } : null);
    });
    return () => { cancelled = true; };
  }, [visible, url, kind, sourceDurationSec]);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const context = element.getContext("2d");
    if (!context) return;
    element.width = Math.min(2048, Math.max(1, Math.ceil(width)));
    element.height = kind === "video" ? 12 : 20;
    context.clearRect(0, 0, element.width, element.height);
    if (!visible || !waveform || waveform.url !== url) return;
    // Decoded duration also covers sources whose graph metadata has not arrived yet.
    const sourceEnd = Math.min(outSec, waveform.summary.durationSec);
    const bars = trackWaveformBars(waveform.summary, { inSec, outSec: sourceEnd, durationSec, speed, loop }, Math.ceil(element.width / 3));
    context.fillStyle = muted ? "rgba(255,255,255,0.22)" : "rgba(160,225,255,0.8)";
    bars.forEach((amplitude, index) => {
      const height = Math.max(1, Math.min(1, amplitude) * element.height);
      context.fillRect(index * 3, (element.height - height) / 2, 2, height);
    });
  }, [visible, waveform, url, width, kind, inSec, outSec, durationSec, speed, loop, muted]);

  const images = frames?.key === frameKey ? frames.images : [];
  return (
    <div ref={root} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
      {kind === "video" && images.length > 0 && (
        <div className="absolute inset-0 flex opacity-60">
          {images.map((image, index) => (
            <div key={index} className="h-full min-w-0 flex-1 bg-cover bg-center" style={{ backgroundImage: `url(${JSON.stringify(image)})` }} />
          ))}
        </div>
      )}
      <canvas ref={canvas} className={`absolute bottom-0 left-0 w-full ${kind === "video" ? "h-3" : "h-5 opacity-70"}`} />
    </div>
  );
}
