'use client';

import { useEffect, useState } from 'react';
import { loadCanvasResources } from '@/presentation/actions/canvas-resources';

type Page = Awaited<ReturnType<typeof loadCanvasResources>>;
export type GalleryItem = Page['items'][number];
export type GalleryProps = { kind: 'all' | 'image' | 'video' | 'audio'; query: string; isZh: boolean };

// Each search mounts a fresh result set. Ignore responses after a filter change.
export function useCanvasResources(kind: GalleryProps['kind'], query: string) {
  const [page, setPage] = useState<Page>();
  const [state, setState] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [request, setRequest] = useState<{ cursor?: Page['nextCursor'] }>({});
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const next = await loadCanvasResources({ kind, query, cursor: request.cursor });
        if (!active) return;
        setPage(previous => previous ? { ...next, items: [...previous.items, ...next.items] } : next);
        setState('ready');
      } catch {
        if (active) setState('failed');
      }
    }, query && !request.cursor ? 250 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [kind, query, request]);

  function loadMore() {
    setState('loading');
    setRequest({ cursor: page?.nextCursor });
  }
  return { page, loading: state === 'loading', failed: state === 'failed', loadMore };
}
