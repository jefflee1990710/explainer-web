'use client';

import { useEffect, useRef } from 'react';
import { Download, X } from 'lucide-react';
import { CanvasDownloadButton } from './canvas-download-button';
import type { GalleryItem } from './use-canvas-resources';

// Native modal keeps keyboard focus inside the preview and supports Escape.
export function CanvasResourcePreview({ item, isZh, onClose }: { item: GalleryItem; isZh: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} aria-label={item.title} onClose={onClose} onClick={event => {
      if (event.target === event.currentTarget) event.currentTarget.close();
    }} className="m-auto max-w-[94vw] overflow-hidden rounded-2xl border border-white/10 bg-[#151619] text-white backdrop:bg-black/85">
      <div className="flex items-center gap-2 px-4 py-2">
        <span className="min-w-0 flex-1 truncate text-sm">{item.title}</span>
        <CanvasDownloadButton kind={item.kind} url={item.url} title={`Scro-${item.id}`} className="grid size-9 shrink-0 place-items-center rounded-full bg-[#c6f24b] text-black">
          <Download className="size-4" />
        </CanvasDownloadButton>
        <button type="button" aria-label={isZh ? '關閉預覽' : 'Close preview'} onClick={() => dialog.current?.close()} className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-white/10"><X className="size-5" /></button>
      </div>
      <div className="grid min-w-[min(20rem,90vw)] place-items-center bg-black">
        {item.kind === 'audio' ? <audio src={item.url} controls autoPlay className="m-5 w-[min(25rem,75vw)]" /> : item.kind === 'video' ? (
          <video src={item.url} controls autoPlay playsInline className="max-h-[75dvh] max-w-full" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- Show the original, uncropped output.
          <img src={item.url} alt={item.title} className="max-h-[75dvh] max-w-full object-contain" />
        )}
      </div>
    </dialog>
  );
}
