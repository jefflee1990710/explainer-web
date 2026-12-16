import type { SequenceEffect } from '@/model/canvas-sequence';

// Camera moves precede screen-space annotations. Preserve insertion order within each group.
export function orderedEffects(effects: readonly SequenceEffect[] = []) {
  return [...effects.filter(e => e.kind === 'motion'), ...effects.filter(e => e.kind !== 'motion')];
}

export function previewEffects(effects: SequenceEffect[] | undefined, time: number) {
  const active = orderedEffects(effects).filter(e => time >= e.startSec && time < e.endSec);
  const transforms: string[] = [];
  const regions = [];
  for (const { kind, id, startSec, endSec, xPct = 50, yPct = 50, widthPct = 30, heightPct = 20, zoomPct = 130 } of active) {
    if (kind === 'motion') {
      const p = (time - startSec) / (endSec - startSec);
      const delta = (zoomPct / 100 - 1) * Math.min(1, 5 * p, 5 * (1 - p));
      // CSS transforms compose right-to-left with the origin pinned to the frame corner.
      transforms.unshift(`translate(${-delta * xPct}%, ${-delta * yPct}%) scale(${1 + delta})`);
    } else {
      const edge = (center: number, size: number) => Math.max(0, Math.min(100 - size, center - size / 2));
      regions.push({ id, kind, left: `${edge(xPct, widthPct)}%`, top: `${edge(yPct, heightPct)}%`, width: `${widthPct}%`, height: `${heightPct}%` });
    }
  }
  return { transform: transforms.join(' ') || undefined, regions };
}
