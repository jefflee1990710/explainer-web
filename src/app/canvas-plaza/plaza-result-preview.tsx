'use client';

import { useState } from 'react';
import { Play } from 'lucide-react';
import type { PlazaMedia as Media } from '@/model/canvas-plaza';
import { PlazaMedia } from './plaza-media';

export function PlazaResultPreview({ result, coverUrl, title }: { result: Media; coverUrl: string; title: string }) {
  const [failed, setFailed] = useState(false);
  if (failed || !result?.url) return <PlazaMedia kind="cover" url={coverUrl} title={title} />;
  if (result.kind === 'image') return (
    // eslint-disable-next-line @next/next/no-img-element -- Use the approved public asset without caching a private copy.
    <img loading="lazy" src={result.url} alt="" className="size-full object-contain" onError={() => setFailed(true)} />
  );
  // A still frame on touch screens and for reduced motion; opening the dialog gives full controls.
  return <span className="relative block size-full min-h-0">
    <video aria-hidden muted playsInline loop preload="metadata" src={`${result.url}#t=0.1`}
      onMouseEnter={event => {
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) void event.currentTarget.play().catch(() => {});
      }}
      onMouseLeave={event => event.currentTarget.pause()} onError={() => setFailed(true)}
      className="absolute inset-0 size-full object-contain" />
    <Play aria-hidden className="pointer-events-none absolute right-2 bottom-2 size-8 rounded-full bg-black/60 p-2 text-white" fill="currentColor" />
  </span>;
}
