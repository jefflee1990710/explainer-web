'use client';

import { useState } from 'react';
import { AudioLines, Download, ImageIcon, Play } from 'lucide-react';
import { CanvasDownloadButton } from './canvas-download-button';
import type { GalleryItem } from './use-canvas-resources';

export function CanvasResourceCard({ item, isZh, onPreview }: {
  item: GalleryItem; isZh: boolean; onPreview: (item: GalleryItem) => void;
}) {
  const [failed, setFailed] = useState(false);
  const Icon = item.kind === 'audio' ? AudioLines : item.kind === 'video' ? Play : ImageIcon;
  return (
    <article className="min-w-0">
      <button type="button" aria-label={`${isZh ? '預覽' : 'Preview'}: ${item.title}`} onClick={() => onPreview(item)}
        className="group relative grid aspect-[4/3] w-full cursor-pointer place-items-center overflow-hidden rounded-xl bg-[#191b1e] ring-1 ring-white/10 hover:ring-[#c6f24b] focus-visible:outline-[#c6f24b]">
        {failed || item.kind === 'audio' ? <Icon className="size-12 text-[#c6f24b]" /> : item.kind === 'image' ? (
          // eslint-disable-next-line @next/next/no-img-element -- Original generated media from multiple blob hosts.
          <img src={item.url} alt="" loading="lazy" className="absolute size-full object-cover" onError={() => setFailed(true)} />
        ) : <video src={item.url} muted playsInline preload="metadata" className="pointer-events-none absolute size-full object-cover" onError={() => setFailed(true)} />}
        {item.kind !== 'image' && <span className="absolute bottom-2 left-2 grid size-8 place-items-center rounded-full bg-black/65 text-white group-hover:bg-[#c6f24b] group-hover:text-black"><Play className="size-3.5 fill-current" /></span>}
      </button>
      <div className="mt-2.5 flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-white" title={item.title}>{item.title}</p>
          <p className="mt-0.5 flex gap-2 text-xs text-white/55">
            {item.title !== item.model && <span className="truncate">{item.model}</span>}
            <time dateTime={item.updatedAt} className="shrink-0">{new Date(item.updatedAt).toLocaleDateString(isZh ? 'zh-Hant' : 'en-US')}</time>
          </p>
        </div>
        <CanvasDownloadButton kind={item.kind} url={item.url} title={`Scro-${item.id}`} className="grid size-9 shrink-0 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-[#c6f24b] focus-visible:outline-[#c6f24b]">
          <Download className="size-4" />
        </CanvasDownloadButton>
      </div>
    </article>
  );
}
