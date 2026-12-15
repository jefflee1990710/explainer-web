'use client';

import { useState } from 'react';
import { ImageIcon, Music, Video } from 'lucide-react';
import type { ExportRow } from './canvas-export-batch';

// Keep selection rows compact, with a fallback when media cannot be previewed.
export function CanvasExportThumbnail({ row }: { row: ExportRow }) {
  const [failed, setFailed] = useState(false);
  const Icon = row.kind === 'audio' ? Music : row.kind === 'video' ? Video : ImageIcon;
  return <span aria-hidden="true" className="relative grid h-10 w-14 shrink-0 place-items-center overflow-hidden rounded-md border border-white/10 bg-black/40 text-white/50">
    {failed || row.kind === 'audio' ? <Icon className="size-4" /> : row.kind === 'image' ? (
      // eslint-disable-next-line @next/next/no-img-element -- Existing generated media URLs, including blobs.
      <img src={row.url} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setFailed(true)} />
    ) : <>
      <video src={row.url} muted playsInline preload="metadata" className="pointer-events-none h-full w-full object-cover" onError={() => setFailed(true)} />
      <Video className="absolute bottom-0.5 right-0.5 size-3 text-white drop-shadow" />
    </>}
  </span>;
}
