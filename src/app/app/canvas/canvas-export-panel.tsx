'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { encodeScdl } from '@/service/canvas/core/scdl/codec';
import { exportScdlAction } from '@/presentation/actions/canvas-scdl';
import type { CanvasAgentGraph } from '@/model/canvas-agent';
import { CanvasDownloadButton } from './canvas-download-button';
import { CanvasExportBatchControls } from './canvas-export-batch-controls';

// Export generated media; fall back to the first result if the selection disappears.
export function CanvasExportPanel({ graph, title, isZh }: {
  graph: CanvasAgentGraph;
  title: string;
  isZh: boolean;
}) {
  const [name, setName] = useState(title);
  const [source, setSource] = useState('');
  const rows = graph.nodes.flatMap(node => {
    const { outputUrl: url, outputKind: kind } = node.data;
    return url && (kind === 'video' || kind === 'image' || kind === 'audio')
      ? [{ id: node.id, url, kind, label: node.data.label || node.id }] : [];
  });
  const row = rows.find(item => item.id === source) ?? rows[0];
  const filename = name.trim().replace(/[\\/:*?"<>|]/g, '-') || 'canvas';
  const button = 'rounded-lg bg-[#c6f24b] px-3 py-2 text-xs font-bold text-black';

  const [downloading, setDownloading] = useState(false);
  async function downloadData() {
    setDownloading(true);
    try {
      const file = await exportScdlAction(encodeScdl(graph));
      if (!file) {
        toast.error(isZh ? '畫布檔案超過 4 MB' : 'Canvas file exceeds 4 MB');
        return;
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([file], { type: 'application/octet-stream' }));
      link.download = `${filename}.scdl`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      toast.error(isZh ? '無法匯出畫布資料' : 'Could not export canvas data');
    } finally { setDownloading(false); }
  }

  return <div className="space-y-4 p-3 text-sm text-white/85">
    <button type="button" disabled={downloading} className={`${button} disabled:opacity-50`} onClick={downloadData}>
      {downloading ? (isZh ? '匯出中…' : 'Exporting…') : (isZh ? '下載資料檔 (.scdl)' : 'Download data file (.scdl)')}
    </button>
    <label className="grid gap-1">
      {isZh ? '匯出內容' : 'Export source'}
      <select className="rounded bg-slate-900 p-2" disabled={!row} value={row?.id ?? ''} onChange={event => setSource(event.target.value)}>
        {!row && <option value="">{isZh ? '尚無可匯出的媒體' : 'No media available to export'}</option>}
        {rows.map(item => <option key={item.id} value={item.id}>{item.label} · {item.kind}</option>)}
      </select>
    </label>
    <label className="grid gap-1">
      {isZh ? '檔名前綴' : 'Filename prefix'}
      <input className="rounded bg-slate-900 p-2" value={name} maxLength={80} onChange={event => setName(event.target.value)} />
    </label>
    {row && <CanvasDownloadButton className={button} project={filename} title={row.label} url={row.url} kind={row.kind}>
      {isZh ? '下載媒體' : 'Download media'}
    </CanvasDownloadButton>}
    <CanvasExportBatchControls rows={rows} prefix={filename} isZh={isZh} />
  </div>;
}
