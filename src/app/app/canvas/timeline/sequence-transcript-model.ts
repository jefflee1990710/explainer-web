// Pure transcript edits keep subtitle times and every supported timeline track in sync.
import { SEQUENCE_LIMITS, type CanvasSequence } from "@/model/canvas-sequence";
import { cuesToSrt, parseSrt, type CaptionCue } from "@/service/canvas/core/captions";
import { audioItemSec, placeClips, sequenceLengthKnown, sequenceTotalSec, type SequenceDurations } from "@/service/canvas/core/sequence/timeline";
import { sequenceItemId } from "@/service/canvas/core/sequence";

export function transcriptCues(seq: CanvasSequence, text: string): CaptionCue[] {
  return parseSrt(seq.captionOverride ?? text);
}

export function editTranscriptCue(seq: CanvasSequence, cues: readonly CaptionCue[], index: number, text: string): CanvasSequence {
  if (!cues[index] || !text.trim() || text.trim() === cues[index]!.text || /\n\s*\n|-->/.test(text)) return seq;
  return { ...seq, captionOverride: cuesToSrt(cues.map((cue, i) => i === index ? { ...cue, text: text.trim() } : cue)) };
}

export type TranscriptCutError = "budget" | "motion" | "timing" | "transition" | "captions" | "last-video" | "video-overlay" | "audio" | "limits";
export type TranscriptCutResult = { seq: CanvasSequence } | { error: TranscriptCutError };

// Select complete cues locally, then ripple gaps backwards so source timestamps remain valid.
export function generateTranscriptCut(seq: CanvasSequence, durations: SequenceDurations, cues: readonly CaptionCue[], mode: 'rough' | 'highlight', budget: number): TranscriptCutResult {
  const total = sequenceTotalSec(seq, durations);
  if (!sequenceLengthKnown(seq, durations) || cues.some(c => c.end > total)) return { error: 'timing' };
  if (cues.some((c, i) => !Number.isFinite(c.start + c.end) || c.start < 0 || c.end <= c.start || (i && c.start < cues[i - 1]!.end))) return { error: 'captions' };
  const score = (text: string) => Number(/[?!？！]/.test(text)) + Number(/\d/.test(text)) + Number(/why|how|secret|result|關鍵|結果|為什麼|如何/i.test(text));
  const candidates = cues.filter(c => c.text.trim());
  if (mode === 'highlight') candidates.sort((a, b) => score(b.text) - score(a.text));
  const kept: CaptionCue[] = [];
  let remaining = Math.round(budget * 1000);
  for (const cue of candidates) {
    const length = Math.round((cue.end - cue.start) * 1000);
    if (length > remaining) continue;
    kept.push(cue);
    remaining -= length;
  }
  if (!kept.length || !Number.isFinite(budget)) return { error: 'budget' };
  kept.sort((a, b) => a.start - b.start);
  let cursor = 0;
  const gaps: CaptionCue[] = [];
  const captions = kept.map(cue => {
    if (cue.start > cursor) gaps.push({ start: cursor, end: cue.start, text: '' });
    cursor = cue.end;
    return { ...cue };
  });
  if (cursor < total) gaps.push({ start: cursor, end: total, text: '' });
  let next = seq;
  for (const gap of gaps.reverse()) {
    const result = deleteTranscriptCue(next, durations, [gap], 0);
    if ('error' in result) return result;
    next = result.seq;
  }
  cursor = 0;
  for (const cue of captions) {
    const length = cue.end - cue.start;
    cue.start = cursor;
    cue.end = cursor = Math.round((cursor + length) * 1000) / 1000;
  }
  return { seq: { ...next, captionOverride: cuesToSrt(captions) } };
}

// A source split needs fresh IDs, while stable refs/src retain wire ownership.
export function deleteTranscriptCue(
  seq: CanvasSequence,
  durations: SequenceDurations,
  cues: readonly CaptionCue[],
  index: number,
  newId: (prefix: string) => string = sequenceItemId,
): TranscriptCutResult {
  const cue = cues[index];
  const total = sequenceTotalSec(seq, durations);
  if (!cue || !sequenceLengthKnown(seq, durations) || !Number.isFinite(cue.start) || !Number.isFinite(cue.end)
    || cue.start < 0 || cue.end <= cue.start || cue.end > total) return { error: "timing" };
  if (placeClips(seq, durations).some((item) => item.transitionSec > 0)) return { error: "transition" };
  if (cues.some((item, i) => !Number.isFinite(item.start) || !Number.isFinite(item.end) || item.start < 0 || item.end <= item.start
    || (i > 0 && item.start < cues[i - 1]!.end))) return { error: "captions" };
  const start = cue.start;
  const end = cue.end;
  const removed = end - start;
  const ripple = (time: number) => time <= start ? time : Math.max(start, time - removed);
  const intersects = (a: number, b: number) => a < end && b > start;

  if (seq.tracks.overlay.some(layer => layer.keyframes?.length && layer.startSec < end && (layer.endSec ?? total) > end)) return { error: 'motion' };
  // Video overlays have no source-in field, so moving their active window would restart playback.
  if (seq.tracks.overlay.some((layer) => layer.kind === "video" && layer.startSec < end
    && (layer.endSec ?? total) > start && (layer.endSec ?? total) > end)) return { error: "video-overlay" };
  const affectedAudio = seq.tracks.audio.filter((item) => intersects(item.startSec, item.startSec + audioItemSec(item, durations[item.ref], total)));
  if (affectedAudio.some((item) => item.loop || item.fadeInSec > 0 || item.fadeOutSec > 0
    || (item.outSec === undefined && durations[item.ref] === undefined))) return { error: "audio" };

  const video = placeClips(seq, durations).flatMap(({ clip, start: a, end: b, inSec, outSec }) => {
    if (!intersects(a, b)) return [clip];
    const parts: CanvasSequence["tracks"]["video"] = [];
    if (a < start) parts.push({ ...clip, inSec, outSec: inSec + (start - a) * clip.speed });
    if (b > end) parts.push({ ...clip, id: parts.length ? newId("clip") : clip.id, inSec: inSec + (end - a) * clip.speed, outSec, transitionIn: undefined });
    return parts;
  });
  if (!video.length) return { error: "last-video" };
  const overlay = seq.tracks.overlay.flatMap((layer) => {
    const a = ripple(layer.startSec);
    const b = ripple(layer.endSec ?? total);
    return b > a ? [{ ...layer, startSec: a, endSec: b }] : [];
  });
  const audio = seq.tracks.audio.flatMap((item) => {
    const a = item.startSec;
    const b = a + audioItemSec(item, durations[item.ref], total);
    if (!intersects(a, b)) return [{ ...item, startSec: ripple(a) }];
    const parts: CanvasSequence["tracks"]["audio"] = [];
    if (a < start) parts.push({ ...item, outSec: item.inSec + start - a });
    if (b > end) parts.push({ ...item, id: parts.length ? newId("audio") : item.id, startSec: ripple(Math.max(a, end)), inSec: item.inSec + end - a, outSec: item.inSec + b - a });
    return parts;
  });
  if (video.length > SEQUENCE_LIMITS.videoClips || audio.length > SEQUENCE_LIMITS.audioItems) return { error: "limits" };
  const keptRefs = new Set(video.map((clip) => clip.ref));
  const excludedVideoRefs = new Set(seq.excludedVideoRefs ?? []);
  for (const clip of seq.tracks.video) {
    if (!keptRefs.has(clip.ref)) {
      excludedVideoRefs.add(clip.ref);
      if (clip.src) excludedVideoRefs.add(clip.src);
    }
  }
  return { seq: {
    ...seq,
    // Keep fully removed audio/image sources registered so wire sync cannot append them again.
    sources: seq.sources ?? [...seq.tracks.video, ...seq.tracks.overlay, ...seq.tracks.audio]
      .flatMap((item) => item.ref ? [{ ref: item.ref, src: item.src }] : []),
    excludedVideoRefs: [...excludedVideoRefs],
    captionOverride: cuesToSrt(cues.filter((_, i) => i !== index).map((item) => ({ ...item, start: ripple(item.start), end: ripple(item.end) }))),
    tracks: { ...seq.tracks, video, overlay, audio },
  } };
}
