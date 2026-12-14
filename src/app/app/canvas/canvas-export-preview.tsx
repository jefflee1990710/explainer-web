'use client';

import { useState } from 'react';
import type { ExportRow, ImageSize } from './canvas-export-batch';

// Centered object-cover matches centerCrop. Guides are never baked into the PNG.
export function CanvasExportPreview({ images, sizes, isZh }: { images: ExportRow[]; sizes: ImageSize[]; isZh: boolean }) {
  const [id, setId] = useState('');
  const [failed, setFailed] = useState('');
  const image = images.find(row => row.id === id) ?? images[0];
  if (!image || !sizes.length) return null;
  return <div className="space-y-2">
    <label className="grid gap-1">{isZh ? '置中裁切預覽' : 'Center crop preview'}
      <select className="min-w-0 rounded bg-slate-900 p-2" value={image.id} onChange={e => setId(e.target.value)}>
        {images.map((row, i) => <option key={row.id} value={row.id}>{i + 1} · {row.label}</option>)}
      </select>
    </label>
    {failed === image.url ? <p>{isZh ? '無法載入預覽' : 'Preview unavailable'}</p> :
      <div className="grid grid-cols-2 gap-2">
        {sizes.map(size => <figure key={size.ratio}>
          <div className="relative overflow-hidden rounded bg-black" style={{ aspectRatio: `${size.width}/${size.height}` }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- Preview existing URLs, including local blobs. */}
            <img className="absolute inset-0 h-full w-full object-cover" src={image.url} alt={image.label} onError={() => setFailed(image.url)} />
            <div className="absolute inset-[10%] border border-dashed border-[#c6f24b] shadow-[0_0_0_200px_#0004]" />
          </div>
          <figcaption className="text-center">{size.ratio}</figcaption>
        </figure>)}
      </div>}
    <p className="text-white/65">{isZh ? '虛線為內縮 10% 的安全區參考，不會輸出。' : 'Dashed lines mark a 10% safe inset. Guides are excluded from exports.'}</p>
  </div>;
}
