'use client';

import { useState } from 'react';
import { batchPlan, imageSizes, runBatch, type BatchProgress, type ExportRow } from './canvas-export-batch';
import { CanvasExportPreview } from './canvas-export-preview';
import { CanvasExportThumbnail } from './canvas-export-thumbnail';

function toggle(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
}

export function CanvasExportBatchControls({ rows, prefix, isZh }: { rows: ExportRow[]; prefix: string; isZh: boolean }) {
  const [ids, setIds] = useState<string[]>([]);
  const [ratios, setRatios] = useState<string[]>([]);
  const [originals, setOriginals] = useState(true);
  const [progress, setProgress] = useState<BatchProgress>();
  const selected = rows.filter(row => ids.includes(row.id));
  const images = selected.filter(row => row.kind === 'image');
  const sizes = imageSizes.filter(size => ratios.includes(size.ratio));
  const jobs = batchPlan(selected, prefix, originals, sizes);
  const busy = progress && progress.done < progress.total;
  const all = selected.length === rows.length;
  if (!rows.length) return null;

  function start() {
    setProgress({ done: 0, total: jobs.length, failed: [] });
    void runBatch(jobs, setProgress);
  }

  return <section className="space-y-2 border-t border-white/10 pt-3 text-xs accent-[#c6f24b]">
    <fieldset disabled={busy} className="min-w-0 space-y-3" onChange={() => setProgress(undefined)}>
      <legend className="mb-2 font-bold text-sm">{isZh ? '批次下載' : 'Batch download'} · {selected.length}/{rows.length}</legend>
      <button type="button" className="text-[#c6f24b]" onClick={() => { setIds(all ? [] : rows.map(row => row.id)); setProgress(undefined); }}>
        {all ? (isZh ? '清除選取' : 'Clear selection') : (isZh ? '全選' : 'Select all')}
      </button>
      <div className="max-h-48 overflow-auto rounded-lg bg-white/5 p-1">
        {rows.map((row, i) => <label key={row.id} className="flex cursor-pointer items-center gap-2 rounded p-2 hover:bg-white/5">
          <input type="checkbox" checked={ids.includes(row.id)} onChange={() => setIds(toggle(ids, row.id))} />
          <CanvasExportThumbnail key={row.url} row={row} />
          <span className="min-w-0 flex-1 truncate" title={row.label}>{i + 1} · {row.label}</span>
          <span className="text-white/60">{row.kind}</span>
        </label>)}
      </div>
      {!!images.length && <>
        <label className="flex gap-2"><input type="checkbox" checked={originals} onChange={e => setOriginals(e.target.checked)} />{isZh ? '保留原圖' : 'Include original images'}</label>
        <div className="space-y-1">
          <p className="font-bold">{isZh ? '圖片尺寸（PNG，可複選）' : 'Image sizes (PNG, select multiple)'}</p>
          {imageSizes.map(size => <label key={size.ratio} className="flex gap-2 py-1">
            <input type="checkbox" checked={ratios.includes(size.ratio)} onChange={() => setRatios(toggle(ratios, size.ratio))} />
            {size.ratio}<span className="ml-auto text-white/65">{size.width} × {size.height}</span>
          </label>)}
        </div>
        <CanvasExportPreview images={images} sizes={sizes} isZh={isZh} />
      </>}
      {jobs.length > 1 && <p className="text-white/65">{isZh ? '請允許瀏覽器下載多個檔案。' : 'Allow multiple downloads in your browser.'}</p>}
      <button type="button" disabled={!jobs.length || (!!images.length && !originals && !sizes.length)} className="rounded-lg bg-[#c6f24b] px-3 py-2 font-bold text-black disabled:opacity-50" onClick={start}>
        {isZh ? `下載 ${jobs.length} 個檔案` : `Download ${jobs.length} file${jobs.length === 1 ? '' : 's'}`}
      </button>
    </fieldset>
    {progress && <div role="status" className="space-y-1 break-words">
      <progress className="w-full" max={progress.total} value={progress.done} />
      <p>{isZh ? '已處理' : 'Processed'} {progress.done}/{progress.total} · {isZh ? '失敗' : 'Failed'} {progress.failed.length}</p>
      {progress.failed.map(name => <p className="text-red-300" key={name}>{name}</p>)}
    </div>}
  </section>;
}
