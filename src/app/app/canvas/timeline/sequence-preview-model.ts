// Pure preview math shares the renderer's placed clips, source windows and linear audio fades.
import type { SequenceAudio, SequenceTransition } from "@/model/canvas-sequence";
import { audioItemSec, type PlacedClip } from "@/service/canvas/core/sequence";

export type PreviewClipFrame = {
  placed: PlacedClip;
  local: number;
  gain: number;
  opacity: number;
  transform?: string;
  clipPath?: string;
};

const clamp = (value: number) => Math.max(0, Math.min(1, value));

export function previewClipFrames(placed: readonly PlacedClip[], time: number): PreviewClipFrame[] {
  const active = placed.filter((p) => p.end > p.start && time >= p.start && time < p.end);
  return active.map((p, index) => {
    const incoming = p.transitionSec > 0 && time < p.start + p.transitionSec;
    const next = active[index + 1];
    const outgoing = next && next.transitionSec > 0;
    const progress = incoming ? clamp((time - p.start) / p.transitionSec) : 1;
    const outProgress = outgoing ? clamp((time - next.start) / next.transitionSec) : 0;
    const effect: SequenceTransition = p.clip.transitionIn?.effect ?? "cut";
    const frame: PreviewClipFrame = {
      placed: p,
      local: p.inSec + (time - p.start) * (p.clip.speed || 1),
      gain: p.clip.muted ? 0 : progress * (1 - outProgress) * Math.pow(10, (p.clip.gainDb ?? 0) / 20),
      opacity: incoming && (effect === "fade" || effect === "dissolve") ? progress : 1,
    };
    if (incoming && effect === "wipeleft") frame.clipPath = `inset(0 0 0 ${(1 - progress) * 100}%)`;
    if (incoming && effect === "wiperight") frame.clipPath = `inset(0 ${(1 - progress) * 100}% 0 0)`;
    if (incoming && effect === "slideleft") frame.transform = `translateX(${(1 - progress) * 100}%)`;
    if (incoming && effect === "slideright") frame.transform = `translateX(${-(1 - progress) * 100}%)`;
    const nextEffect = next?.clip.transitionIn?.effect;
    if (outgoing && nextEffect === "slideleft") frame.transform = `translateX(${-outProgress * 100}%)`;
    if (outgoing && nextEffect === "slideright") frame.transform = `translateX(${outProgress * 100}%)`;
    return frame;
  });
}

export function previewAudioFrame(item: SequenceAudio, sourceSec: number | undefined, total: number, time: number) {
  const length = audioItemSec(item, sourceSec, total);
  const elapsed = time - item.startSec;
  // stream_loop repeats the entire input. atrim removes the in point only on the first cycle.
  let local = item.inSec + Math.max(0, elapsed);
  if (item.loop && sourceSec && sourceSec > 0) local %= sourceSec;
  const fadeIn = item.fadeInSec > 0 ? clamp(elapsed / Math.min(item.fadeInSec, length)) : 1;
  const fadeOut = item.fadeOutSec > 0 ? clamp((length - elapsed) / Math.min(item.fadeOutSec, length)) : 1;
  const active = length > 0.05 && elapsed >= 0 && elapsed < length;
  return { active, local, gain: active ? Math.pow(10, item.gainDb / 20) * fadeIn * fadeOut : 0 };
}

export type PreviewMedia = Pick<HTMLMediaElement, "currentTime" | "duration" | "readyState" | "paused" | "playbackRate" | "pause" | "play" | "seeking">;

// Force seeks immediately, including small scrubs. Normal playback corrects only measurable drift.
export function syncPreviewMedia(el: PreviewMedia, active: boolean, local: number, playing: boolean, speed = 1, force = false) {
  if (!active) {
    if (!el.paused) el.pause();
    return;
  }
  el.playbackRate = speed;
  if (el.readyState < 1) return;
  const target = Math.max(0, Number.isFinite(el.duration) ? Math.min(local, Math.max(0, el.duration - 0.001)) : local);
  if ((force || Math.abs(el.currentTime - target) > 0.12) && (!el.seeking || force)) el.currentTime = target;
  if (playing && el.paused) void el.play().catch(() => {});
  if (!playing && !el.paused) el.pause();
}

// FFmpeg's sidechain uses threshold .03, ratio 8, 20 ms attack and 400 ms release.
export function previewDuckGain(rms: number, previous: number, deltaSec: number): number {
  const desired = rms > 0.03 ? Math.pow(0.03 / rms, 1 - 1 / 8) : 1;
  const seconds = desired < previous ? 0.02 : 0.4;
  return previous + (desired - previous) * (1 - Math.exp(-Math.max(0, deltaSec) / seconds));
}
