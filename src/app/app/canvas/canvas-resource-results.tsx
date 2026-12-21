'use client';

import { useState } from 'react';
import { Images, LoaderCircle } from 'lucide-react';
import { CanvasResourceCard } from './canvas-resource-card';
import { CanvasResourcePreview } from './canvas-resource-preview';
import { useCanvasResources, type GalleryItem, type GalleryProps } from './use-canvas-resources';

export function CanvasResourceResults({ kind, query, isZh }: GalleryProps) {
  const { page, failed, loading, loadMore } = useCanvasResources(kind, query);
  const [preview, setPreview] = useState<GalleryItem>();

  return (
    <div className="w-full min-w-0 pb-6">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))] gap-x-4 gap-y-6">
        {page?.items.map(item => <CanvasResourceCard key={item.id} item={item} isZh={isZh} onPreview={setPreview} />)}
      </div>
      {!loading && !failed && !page?.items.length && (
        <div role="status" className="flex min-h-56 flex-col items-center justify-center gap-3 text-center text-sm text-white/60">
          <Images className="size-8 text-[#c6f24b]" />
          {query ? (isZh ? '找不到相符的素材，請試試其他關鍵字。' : 'No matches. Try a different search.')
            : (isZh ? '在畫布生成的素材完成後會顯示在這裡。' : 'Your canvas media will appear here when generation finishes.')}
        </div>
      )}
      <div role="status" className="flex flex-col items-center gap-3 text-sm text-white/60 not-empty:py-7">
        {loading ? <><LoaderCircle className="size-5 animate-spin text-[#c6f24b]" />{isZh ? '載入中…' : 'Loading…'}</> : <>
          {failed && (isZh ? '無法載入素材。' : 'Could not load media.')}
          {(failed || page?.nextCursor) && <button type="button" onClick={loadMore}
            className="cursor-pointer rounded-full border border-white/15 px-5 py-2 text-white hover:border-[#c6f24b] hover:text-[#c6f24b] focus-visible:outline-[#c6f24b]">
            {failed ? (isZh ? '重試' : 'Retry') : (isZh ? '載入更多' : 'Load more')}
          </button>}
        </>}
      </div>
      {preview && <CanvasResourcePreview item={preview} isZh={isZh} onClose={() => setPreview(undefined)} />}
    </div>
  );
}
