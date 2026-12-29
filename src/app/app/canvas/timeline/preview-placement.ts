import type { Region } from '@/model/canvas-sequence';

export type Corner = 'nw' | 'ne' | 'sw' | 'se';
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function dragBox(r: Region, corner: Corner | undefined, dx: number, dy: number, bounded: boolean): Region {
  const min = bounded ? 0 : -50;
  if (!corner) return {
    ...r, x: clamp(r.x + dx, min, bounded ? 100 - r.w : 99),
    y: clamp(r.y + dy, min, bounded ? 100 - r.h : 99),
  };
  const west = corner.endsWith('w'), north = corner.startsWith('n');
  const dw = (west ? -dx : dx) / r.w, dh = (north ? -dy : dy) / r.h;
  const maxW = bounded ? (west ? r.x + r.w : 100 - r.x) : 150;
  const maxH = bounded ? (north ? r.y + r.h : 100 - r.y) : Infinity;
  const scale = clamp(1 + (Math.abs(dw) > Math.abs(dh) ? dw : dh),
    bounded ? Math.max(2/r.w, 2/r.h) : 5/r.w,
    Math.min(maxW/r.w, maxH/r.h, west ? 1+(r.x-min)/r.w : Infinity, north ? 1+(r.y-min)/r.h : Infinity));
  const w = Math.max(bounded ? 2 : 5, r.w * scale), h = Math.max(bounded ? 2 : 0, r.h * scale);
  return { ...r, w, h, x: west ? clamp(r.x+r.w-w,min,100) : r.x, y: north ? clamp(r.y+r.h-h,min,100) : r.y };
}
