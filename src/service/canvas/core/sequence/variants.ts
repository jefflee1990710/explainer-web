import type { CanvasSequence, SequenceLayer } from '@/model/canvas-sequence';

// Keep the active edit at the root so existing render jobs need no version selection.
export function switchFormat(seq: CanvasSequence, aspectRatio: CanvasSequence['aspectRatio']): CanvasSequence {
  if (seq.aspectRatio === aspectRatio) return seq;
  const { versions = [], ...current } = seq;
  const target = versions.find(v => v.aspectRatio === aspectRatio) ?? { ...current, aspectRatio };
  return { ...target, versions: [...versions.filter(v => v.aspectRatio !== aspectRatio && v.aspectRatio !== current.aspectRatio), current] };
}

export function motionPoints({ x, y, scalePct, opacity, rotationDeg = 0, keyframes }: SequenceLayer) {
  return [{ sec: 0, x, y, scalePct, opacity, rotationDeg, easing: undefined },
    ...(keyframes ?? []).map(p => ({ ...p, rotationDeg: p.rotationDeg ?? rotationDeg }))];
}

// Generate editable points, including enough overscan for pans.
export function kenBurns(preset: 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right', sec: number): Partial<SequenceLayer> {
  const wide = { x: 0, y: 0, scalePct: 100 };
  const close = { x: -10, y: -10, scalePct: 120 };
  const [from, to] = preset === 'zoom-in' ? [wide, close] : preset === 'zoom-out' ? [close, wide]
    : [{ ...close, x: preset === 'pan-left' ? 0 : -20 }, { ...close, x: preset === 'pan-left' ? -20 : 0 }];
  return { ...from, cover: true, rotationDeg: 0, opacity: 1,
    keyframes: [{ ...to, sec, opacity: 1, rotationDeg: 0, easing: 'ease-in-out' }] };
}

// ASS uses integer milliseconds for both fade and movement.
export function textMotion(layer: SequenceLayer, total: number) {
  const end = Math.min(total, layer.endSec ?? total);
  const ms = layer.textAnimation && layer.textAnimation !== 'none' ? Math.max(0, Math.min(400, Math.floor((end - layer.startSec) * 500))) : 0;
  return { end, ms, rise: layer.textAnimation === 'rise' ? 6 : 0 };
}

export function textMotionAt(layer: SequenceLayer, time: number, total: number) {
  const { end, ms, rise } = textMotion(layer, total);
  const enter = ms ? Math.max(0, Math.min(1, (time - layer.startSec) * 1000 / ms)) : 1;
  return { opacity: ms ? Math.max(0, Math.min(enter, (end - time) * 1000 / ms)) : 1, offsetPct: rise * (1 - enter) };
}

export function overlayAt(layer: SequenceLayer, timelineSec: number) {
  const points = motionPoints(layer);
  const t = Math.max(0, timelineSec - layer.startSec);
  const right = points.find(p => p.sec > t) ?? points.at(-1)!;
  const left = points[Math.max(0, points.indexOf(right) - 1)]!;
  const u = Math.min(1, (t - left.sec) / (right.sec - left.sec || 1));
  const progress = right.easing === 'ease-in' ? u*u : right.easing === 'ease-out' ? u*(2-u)
    : right.easing === 'ease-in-out' ? u*u*(3-2*u) : u;
  const sample = (prop: 'x' | 'y' | 'scalePct' | 'opacity' | 'rotationDeg') => left[prop] * (1 - progress) + right[prop] * progress;
  return { x: sample('x'), y: sample('y'), scalePct: sample('scalePct'), opacity: sample('opacity'), rotationDeg: sample('rotationDeg') };
}

export function coversFrame(layer: SequenceLayer) {
  return layer.cover ?? (layer.id.startsWith('broll-') && layer.x === 0 && layer.y === 0 && layer.scalePct === 100);
}
