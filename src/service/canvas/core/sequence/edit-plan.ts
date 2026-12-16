import { z } from 'zod';
import {
  canvasSequenceSchema, SEQUENCE_LIMITS, sequenceEffectSchema, sequenceLayerSchema, type CanvasSequence,
} from '@/model/canvas-sequence';
import { cuesToSrt, parseSrt } from '../captions';
import { sequenceIssues } from './checks';
import { audioItemSec, placeClips, sequenceLengthKnown, sequenceTotalSec, type PlacedClip } from './timeline';

const seconds = z.number().finite().min(0).max(SEQUENCE_LIMITS.maxTotalSec);
const span = { startSec: seconds, endSec: seconds };
const text = z.string().trim().min(1).max(300);
const ref = z.string().min(1).max(512);
type Span = { startSec: number; endSec: number };
const ordered = (s: Span) => s.endSec > s.startSec;
const { kind, xPct, yPct, widthPct, heightPct, zoomPct } = sequenceEffectSchema.shape;

// Keep provider output strict, including nested items. IDs are local to the document.
export const sequenceEditPlanSchema = z.object({
  summary: z.string().trim().min(1).max(2000),
  highlights: z.array(z.object({ ...span, title: text }).strict().refine(ordered)).max(SEQUENCE_LIMITS.videoClips).optional(),
  effects: z.array(z.object({ ...span, kind, xPct, yPct, widthPct, heightPct, zoomPct }).strict().refine(ordered)).max(SEQUENCE_LIMITS.effects).optional(),
  broll: z.array(z.object({ ...span, ref }).strict().refine(ordered)).max(SEQUENCE_LIMITS.overlays).optional(),
  sounds: z.array(z.object({ ...span, ref, gainDb: z.number().min(-40).max(12).optional() }).strict().refine(ordered)).max(SEQUENCE_LIMITS.audioItems).optional(),
  titles: z.array(z.object({ ...span, text }).strict().refine(ordered)).max(SEQUENCE_LIMITS.overlays).optional(),
  beatCuts: z.array(seconds).max(SEQUENCE_LIMITS.videoClips).optional(),
}).strict();
export type SequenceEditPlan = z.infer<typeof sequenceEditPlanSchema>;
type Input = Span & {
  seq: CanvasSequence; plan: SequenceEditPlan; auto: boolean; durations: Record<string, number>;
  kinds: Record<string, string>; captionsText: string;
};
const round = (v: number) => Math.round(v * 1000) / 1000;
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

// Beat timestamps stay on the continuous music clock. Trim each clip's tail to
// make the next clip start on the requested beat. The final end is optional.
function keepRanges(plan: SequenceEditPlan, clips: PlacedClip[], total: number) {
  const { highlights = [], beatCuts = [] } = plan;
  check(!highlights.length || !beatCuts.length, 'Choose either highlights or beat cuts.');
  let ranges: Span[] = highlights;
  if (beatCuts.length) {
    check(clips.length >= 2 && [clips.length - 1, clips.length].includes(beatCuts.length), 'Supply one beat per clip boundary and optionally the final end.');
    check(beatCuts.some((t, i) => i < clips.length - 1 && round(t) < clips[i].end), 'Beat cuts must move a clip boundary.');
    ranges = clips.map(({ start, end }, i) => {
      const length = beatCuts[i] === undefined ? end - start : beatCuts[i] - (beatCuts[i - 1] ?? 0);
      check(length > 0 && round(start + length) <= end, 'Beat interval exceeds the clip or is out of order.');
      return { startSec: start, endSec: round(start + length) };
    });
  }
  let cursor = 0;
  const windows: (Span & { shift: number })[] = [];
  for (const { startSec, endSec } of ranges) {
    const prev = windows.at(-1);
    check(startSec >= (prev?.endSec ?? 0) && endSec <= total && round(endSec - startSec) > 0, 'Keep ranges must be ordered, disjoint and within the timeline.');
    if (prev && prev.endSec === startSec) prev.endSec = endSec;
    else windows.push({ startSec, endSec, shift: cursor - startSec });
    cursor = round(cursor + endSec - startSec);
  }
  check(cursor < total, 'Cuts must shorten the timeline.');
  return { windows, length: cursor };
}

function build(input: Input): CanvasSequence {
  const { startSec, endSec, durations, kinds, auto } = input;
  const plan = sequenceEditPlanSchema.parse(input.plan);
  // Zod returns a private copy. Nothing escapes until all tracks validate.
  const seq = canvasSequenceSchema.parse(input.seq);
  const tracks = seq.tracks;
  const total = sequenceTotalSec(seq, durations);
  check(sequenceLengthKnown(seq, durations) && Number.isFinite(total), 'Unknown timeline duration.');
  check(startSec >= 0 && endSec > startSec && endSec <= total, 'Invalid edit region.');
  const issue = sequenceIssues(seq, durations)[0];
  check(!issue, issue?.message ?? 'Invalid sequence.');
  const wired = (id: string | undefined, expected: string) => {
    check(id && Object.hasOwn(kinds, id) && kinds[id] === expected, `Expected wired ${expected} input.`);
    const duration = durations[id];
    check(duration === undefined || (Number.isFinite(duration) && duration > 0), 'Invalid media duration.');
  };
  for (const clip of tracks.video) wired(clip.ref, 'video');
  for (const item of tracks.audio) wired(item.ref, 'audio');
  for (const layer of tracks.overlay) if (layer.kind !== 'text') wired(layer.ref, layer.kind);
  const ids = new Set([...tracks.video, ...tracks.overlay, ...tracks.audio, ...(seq.effects ?? [])].map(i => i.id));
  let counter = 0;
  function nextId() {
    while (ids.has(`edit-${++counter}`)) { /* Skip existing IDs. */ }
    return `edit-${counter}`;
  }
  const cutting = !!(plan.highlights?.length || plan.beatCuts?.length);
  const clips = placeClips(seq, durations);
  const beats = !!plan.beatCuts?.length;
  check(!cutting || (auto === true && startSec === 0 && endSec === total), 'Cuts require Auto on the entire timeline.');
  const { windows, length } = cutting ? keepRanges(plan, clips, total) : { windows: [{ startSec, endSec, shift: 0 }], length: total };

  // New cues must survive in full. Existing cues may be clipped to kept frames.
  function mapSpan(s: Span) {
    const window = windows.find(w => s.startSec >= w.startSec && s.endSec <= w.endSec);
    check(window, 'Cue extends outside the selected or retained range.');
    return window.shift ? { startSec: round(s.startSec + window.shift), endSec: round(s.endSec + window.shift) }
      : { startSec: s.startSec, endSec: s.endSec };
  }
  function parts(start: number, end: number) {
    check(end > start, 'Invalid existing item duration.');
    return windows.flatMap(w => {
      const a = Math.max(start, w.startSec), b = Math.min(end, w.endSec);
      return a < b ? [{ a, b, ...mapSpan({ startSec: a, endSec: b }) }] : [];
    });
  }
  if (cutting) {
    check(clips.every(c => !c.transitionSec), 'Remove transitions before cutting.');
    tracks.video = clips.flatMap(c => parts(c.start, c.end).map(({ a, b }, i) => {
      const inSec = c.inSec + (a - c.start) * c.clip.speed;
      const outSec = Math.min(c.outSec, c.inSec + (b - c.start) * c.clip.speed);
      check(outSec - inSec >= 0.04 && b - a >= 1 / seq.fps, 'Cut is shorter than a renderable frame.');
      return { ...c.clip, id: i ? nextId() : c.clip.id, inSec, outSec };
    }));
    check(sequenceTotalSec(seq, durations) === length, 'Cut cannot be represented at timeline precision.');
    tracks.overlay = tracks.overlay.flatMap(layer => {
      const end = Math.min(layer.endSec ?? total, total);
      return parts(layer.startSec, end).map(({ a, b, startSec, endSec }, i) => {
        if (layer.kind === 'video' || layer.keyframes?.length || (layer.textAnimation && layer.textAnimation !== 'none')) {
          check(a === layer.startSec && b === end, 'Cannot split an animated or video layer.');
        }
        return { ...layer, id: i ? nextId() : layer.id, startSec, endSec };
      });
    });
    tracks.audio = tracks.audio.flatMap(item => {
      const end = round(item.startSec + audioItemSec(item, durations[item.ref], total));
      if (beats && item.startSec === 0 && end >= length) return [item];
      return parts(item.startSec, end).map(({ a, b, startSec, endSec }, i) => {
        if (item.loop || item.fadeInSec || item.fadeOutSec) check(a === item.startSec && b === end, 'Cannot split looped or faded audio.');
        check(endSec - startSec > 0.05, 'Audio fragment too short.');
        return { ...item, id: i ? nextId() : item.id, startSec,
          inSec: round(item.inSec + a - item.startSec), outSec: round(item.inSec + b - item.startSec) };
      });
    });
    if (seq.effects) seq.effects = seq.effects.flatMap(effect => parts(effect.startSec, effect.endSec).map(({ a, b, startSec, endSec }) => {
      check(a === effect.startSec && b === effect.endSec, 'Cannot split a timed effect.');
      return { ...effect, startSec, endSec };
    }));
    const captions = seq.captionOverride ?? input.captionsText;
    if (captions.includes('-->')) {
      const cues = parseSrt(captions);
      check(cues.length === captions.split('-->').length - 1, 'Cannot safely retime malformed captions.');
      seq.captionOverride = cuesToSrt(cues.flatMap(cue => parts(cue.start, cue.end).map(p => ({ start: p.startSec, end: p.endSec, text: cue.text }))));
    }
  }
  for (const effect of plan.effects ?? []) (seq.effects ??= []).push({ ...effect, ...mapSpan(effect), id: nextId() });
  const addLayer = (layer: z.input<typeof sequenceLayerSchema>) => tracks.overlay.push(sequenceLayerSchema.parse(layer));
  for (const item of plan.broll ?? []) {
    const kind = kinds[item.ref];
    check(kind === 'video' || kind === 'image', 'B-roll requires a video or image.');
    wired(item.ref, kind);
    addLayer({ ...item, ...mapSpan(item), id: nextId(), kind, x: 0, y: 0, cover: true, scalePct: 100 });
  }
  for (const item of plan.titles ?? []) addLayer({ ...item, ...mapSpan(item), id: nextId(), kind: 'text', position: 'center', box: true });
  for (const item of plan.sounds ?? []) {
    wired(item.ref, 'audio');
    const { startSec, endSec } = mapSpan(item);
    const outSec = round(endSec - startSec);
    check(outSec > 0.05 && outSec <= (durations[item.ref] ?? Infinity) && startSec + outSec <= endSec + 1e-9, 'Invalid sound duration.');
    tracks.audio.push({ id: nextId(), ref: item.ref, startSec, inSec: 0, outSec, gainDb: item.gainDb ?? 0,
      fadeInSec: 0, fadeOutSec: 0, duck: false, loop: false });
  }
  check(cutting || counter > 0, 'Empty edit plan.');
  const result = canvasSequenceSchema.parse(seq);
  const error = sequenceIssues(result, durations)[0];
  check(!error, error?.message ?? 'Invalid edit.');
  return result;
}

export function compileSequenceEdit(input: Input): { seq: CanvasSequence } | { error: string } {
  try {
    return { seq: build(input) };
  } catch (error) {
    if (error instanceof z.ZodError) return { error: error.issues[0]?.message ?? 'Invalid edit plan.' };
    return { error: error instanceof Error ? error.message : 'Invalid edit plan.' };
  }
}
