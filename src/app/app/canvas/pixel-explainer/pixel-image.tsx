'use client';

import { ImageIcon, Loader2, TriangleAlert } from 'lucide-react';
import type { CanvasNode } from '@/model/canvas';
import { isOutputStale } from '@/service/canvas/core/stale-outputs';
import { isBusyStatus } from '@/service/canvas/core/upstream';

type Props = { node?: CanvasNode; cell?: number; ratio: string; label: string; tag?: string; isZh: boolean; compact?: boolean; fit?: 'cover' | 'contain' };

// Dividers in a generated 2x2 grid drift slightly, so each crop trims 2% off every side.
const SPAN = 48, SIZE = 10000 / SPAN;
const offset = (index: number) => `${-((index * 50 + 1) / SPAN) * 100}%`;

export function PixelImage({ node, cell, ratio, label, tag, isZh, compact, fit = 'cover' }: Props) {
  const data = node?.data ?? {};
  const url = data.outputUrl, stale = isOutputStale(data), busy = isBusyStatus(data.status), failed = data.status === 'failed';
  const Icon = busy ? Loader2 : failed ? TriangleAlert : ImageIcon;
  return <div className={`relative w-full overflow-hidden rounded-md border bg-[#07090d] ${stale ? 'border-amber-400/60' : failed ? 'border-rose-400/60' : 'border-white/10'}`} style={{ aspectRatio: ratio }}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {url && <img src={url} alt={label} loading="lazy" decoding="async" draggable={false}
      className={`absolute max-w-none ${fit === 'contain' ? 'object-contain' : 'object-cover'} ${stale || busy ? 'opacity-45' : ''}`}
      style={cell === undefined ? { inset: 0, width: '100%', height: '100%' }
        : { width: `${SIZE}%`, height: `${SIZE}%`, left: offset(cell % 2), top: offset(Math.floor(cell / 2)) }} />}
    {(!url || busy) && <div className="absolute inset-0 grid place-items-center">
      <Icon aria-label={label} className={`${compact ? 'size-3' : 'size-5'} ${busy ? 'animate-spin text-[#c6f24b]' : failed ? 'text-rose-300' : 'text-white/25'}`} />
    </div>}
    {!compact && (stale || tag) && url && <span className={`absolute top-1 left-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${stale ? 'bg-amber-500/90 text-[#11141b]' : 'bg-black/70 text-white/85'}`}>
      {stale ? (isZh ? '舊版本' : 'Outdated') : tag}
    </span>}
  </div>;
}
