import {
  sequenceLayerSchema,
  SEQUENCE_LIMITS,
  type CanvasSequence,
  type Region,
  type layouts,
} from '@/model/canvas-sequence';

export type Layout = (typeof layouts)[number];
export function rect(x = 0, y = 0, w = 100, h = 100): Region {
  return { x, y, w, h, fx: 50, fy: 50, fit: 'cover' };
}

// Use the same even pixel boundaries for adjacent cells and browser playback.
export function pixels(r: Region, width: number, height: number) {
  const x = (p: number) => Math.round((p * width) / 200) * 2;
  const y = (p: number) => Math.round((p * height) / 200) * 2;
  return { x: x(r.x), y: y(r.y), w: x(r.x + r.w) - x(r.x), h: y(r.y + r.h) - y(r.y) };
}

export function cells(layout: Layout, count: number, wide: boolean) {
  if (layout === 'auto') layout = count !== 2 ? 'grid' : wide ? 'side' : 'split';
  if (layout === 'reaction') return [rect(0, 20, 100, 50), rect(0, 65, 38, 35)];
  if (layout === 'pip') return [rect(), rect(63, 60, 33, 33)];
  if (layout === 'split') return [rect(0, 0, 100, 50), rect(0, 50, 100, 50)];
  if (layout === 'side') return [rect(0, 0, 50, 100), rect(50, 0, 50, 100)];
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  return Array.from({ length: count }, (_, i) =>
    rect(((i % cols) * 100) / cols, (Math.floor(i / cols) * 100) / rows, 100 / cols, 100 / rows),
  );
}

export function setRegion(seq: CanvasSequence, id: string, region?: Region): CanvasSequence {
  const update = <T extends { id: string }>(item: T) => (item.id === id ? { ...item, region } : item);
  return {
    ...seq,
    speaker: undefined,
    tracks: { ...seq.tracks, video: seq.tracks.video.map(update), overlay: seq.tracks.overlay.map(update) },
  };
}

// The first clip owns duration. Fill missing slots from subsequent cuts only on explicit preset application.
export function arrange(seq: CanvasSequence, preset: Layout | Region[]) {
  const { video, overlay } = seq.tracks;
  const videos = overlay.filter((l) => l.kind === 'video');
  const regions = Array.isArray(preset)
    ? preset
    : cells(preset, video.length + videos.length, ['21:9', '16:9'].includes(seq.aspectRatio));
  const move = Math.max(0, regions.length - 1 - videos.length);
  if (
    !video.length ||
    videos.length + 1 > regions.length ||
    regions.length > video.length + videos.length ||
    overlay.length + move > SEQUENCE_LIMITS.overlays
  )
    return;
  const extra = video.slice(1, 1 + move);
  if (
    extra.some((c) => c.outSec !== undefined && c.outSec <= c.inSec) ||
    video.slice(1, move + 2).some((c) => move && c.transitionIn && c.transitionIn.effect !== 'cut')
  )
    return;
  const converted = extra.map((c) =>
    sequenceLayerSchema.parse({
      id: c.id,
      kind: 'video',
      ref: c.ref,
      src: c.src,
      inSec: c.inSec,
      speed: c.speed,
      endSec: c.outSec === undefined ? undefined : (c.outSec - c.inSec) / c.speed,
    }),
  );
  const layers = [...overlay, ...converted];
  let index = 1;
  return {
    ...seq,
    speaker: undefined,
    tracks: {
      ...seq.tracks,
      video: [video[0]!, ...video.slice(1 + move)].map((c) => ({ ...c, region: regions[0] })),
      overlay: layers.map((l) =>
        l.kind === 'video' && index < regions.length ? { ...l, region: regions[index++] } : l,
      ),
    },
  };
}

export function focusAt(r: Region, time: number) {
  const point = r.tracking?.findLast((p) => p.at <= time);
  return point ? { ...r, fx: point.x, fy: point.y } : r;
}

// Half-second windows. Keep the current shot through pauses and isolated transients.
export function speakerCuts(a: number[], b: number[]) {
  const cuts: { start: number; end: number }[] = [];
  let start = -1,
    streak = 0;
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const [current, other] = start < 0 ? [a[i], b[i]] : [b[i], a[i]];
    streak = other > Math.max(0.035, current * 1.5) ? streak + 1 : 0;
    if (streak < 2) continue;
    if (start < 0) start = (i - 1) / 2;
    else {
      cuts.push({ start, end: (i - 1) / 2 });
      start = -1;
    }
    streak = 0;
  }
  if (start >= 0) cuts.push({ start, end: length / 2 });
  return cuts;
}
