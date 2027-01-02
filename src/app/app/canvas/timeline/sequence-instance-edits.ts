// Instance edits keep source wires intact so trims survive graph sync and reloads.
import { SEQUENCE_LIMITS, canvasSequenceSchema, type CanvasSequence } from "@/model/canvas-sequence";
import { placeClips, sequenceItemId, type SequenceDurations } from "@/service/canvas/core/sequence";
import type { SequenceSelection } from "./sequence-timeline-model";

export function splitSequenceClip(seq: CanvasSequence, id: string, time: number, durations: SequenceDurations): CanvasSequence {
  if (seq.tracks.video.length >= SEQUENCE_LIMITS.videoClips) return seq;
  const placed = placeClips(seq, durations).find((item) => item.clip.id === id);
  if (!placed || !Number.isFinite(time)) return seq;
  const frame = 1 / seq.fps;
  const offset = Math.round((time - placed.start) * seq.fps) / seq.fps;
  const duration = placed.end - placed.start;
  if (offset < frame - 1e-6 || duration - offset < frame - 1e-6) return seq;
  const cut = placed.inSec + offset * placed.clip.speed;
  const left = { ...placed.clip, outSec: cut };
  const right = { ...placed.clip, id: sequenceItemId("clip"), inSec: cut };
  delete right.transitionIn;
  const video = [...seq.tracks.video];
  video.splice(placed.index, 1, left, right);
  return { ...seq, tracks: { ...seq.tracks, video } };
}

export function removeSequenceItem(seq: CanvasSequence, selection: SequenceSelection): CanvasSequence {
  if (!selection) return seq;
  if (selection.kind === "effect") return { ...seq, effects: seq.effects?.filter((item) => item.id !== selection.id) };
  const video = seq.tracks.video.filter((item) => selection.kind !== "clip" || item.id !== selection.id);
  // The primary track closes the gap automatically through sequential placement.
  if (video[0]?.transitionIn) video[0] = { ...video[0], transitionIn: undefined };
  return {
    ...seq,
    tracks: {
      ...seq.tracks,
      video,
      overlay: seq.tracks.overlay.filter((item) => selection.kind !== "layer" || item.id !== selection.id),
      audio: seq.tracks.audio.filter((item) => selection.kind !== "audio" || item.id !== selection.id),
    },
  };
}

export function appendSequenceSource(seq: CanvasSequence, ref: string, kind: "video" | "image" | "audio"): CanvasSequence {
  const source = seq.sources?.find((item) => item.ref === ref);
  if (!source) return seq;
  const track = kind === "video" ? "video" : kind === "audio" ? "audio" : "overlay";
  const limit = kind === "video" ? SEQUENCE_LIMITS.videoClips : kind === "audio" ? SEQUENCE_LIMITS.audioItems : SEQUENCE_LIMITS.overlays;
  if (seq.tracks[track].length >= limit) return seq;
  const item = kind === "video"
    ? { id: sequenceItemId("clip"), ...source }
    : kind === "audio"
      ? { id: sequenceItemId("audio"), ...source }
      : { id: sequenceItemId("layer"), kind: "image", ...source };
  return canvasSequenceSchema.parse({ ...seq, tracks: { ...seq.tracks, [track]: [...seq.tracks[track], item] } });
}

export function stepSequenceFrame(time: number, direction: -1 | 1, fps: number, totalSec: number): number {
  return Math.max(0, Math.min(totalSec, (Math.round(time * fps) + direction) / fps));
}
