'use client';

import { useState } from 'react';
import { NodeImagePreview } from './node-image-preview';

// Keep non-preset frames exact instead of rounding to a text-mode preset.
function frameRatio(width: number, height: number) {
  let a = width, b = height;
  while (b) [a, b] = [b, a % b];
  return `${width / a}:${height / a}`;
}

export function StartFrameRatio({ src, isZh }: { src?: string; isZh: boolean }) {
  const [ratio, setRatio] = useState<string | null>();
  return (
    <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0b0e14] px-2 py-1 text-[11px] text-white/90">
      {src && ratio !== null ? (
        <NodeImagePreview src={src} alt="" className="h-6 w-9 shrink-0 object-contain"
          onError={() => setRatio(null)}
          onLoad={({ currentTarget: { naturalWidth: w, naturalHeight: h } }) => setRatio(w && h ? frameRatio(w, h) : null)} />
      ) : (
        <span aria-hidden="true" className="h-6 w-9 shrink-0 rounded border border-dashed border-white/15" />
      )}
      <span className="truncate" title={ratio ?? undefined}>{ratio ? `${isZh ? '首幀' : 'Start frame'} · ${ratio}` : (isZh ? '跟隨首幀' : 'Match first frame')}</span>
    </div>
  );
}
