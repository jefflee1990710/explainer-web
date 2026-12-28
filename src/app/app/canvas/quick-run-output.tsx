'use client';

import type { CanvasNode } from '@/model/canvas';
import { recordOutputDownload } from './download-canvas-file';
import { CanvasDownloadButton } from './canvas-download-button';
import { formatCanvasJobError } from './format-canvas-job-error';

export function QuickRunOutput({ node, title, stale, isZh }: { node: CanvasNode; title: string; stale: boolean; isZh: boolean }) {
  const { label, status, outputKind: kind, outputUrl: url, text, aspectRatio, resolution, modelId, lastError } = node.data;
  const name = label || (isZh ? '成品' : 'Output');
  const state = !isZh ? (status === 'running' ? 'Generating…' : status === 'queued' ? 'Queued' : status === 'failed' ? 'Failed' : stale ? 'Outdated' : url || text ? 'Ready' : 'Waiting') : status === 'running' ? '生成中…' : status === 'queued' ? '排隊中…' : status === 'failed' ? '生成失敗' : stale ? '舊版本' : url || text ? '已完成' : '等待生成';
  return <article className="min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-[#10141c]">
    <div className="grid aspect-square place-items-center overflow-hidden bg-black/25">
      {kind === 'text' && text ? <p className="h-full w-full overflow-auto p-4 text-sm whitespace-pre-wrap select-text">{text}</p> :
        url && kind === 'image' ? <a href={url} target="_blank" rel="noreferrer" className="h-full min-h-0 w-full">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={name} className="size-full object-contain" />
        </a> : url && kind === 'video' ? <video controls playsInline preload="metadata" src={url} className="size-full object-contain" /> :
        url && kind === 'audio' ? <audio controls src={url} className="w-full" /> :
        <span className="text-sm text-white/45">{name} · {[aspectRatio, resolution?.toUpperCase()].filter(Boolean).join(' ')}</span>}
    </div>
    <div className="flex items-center justify-between gap-2 p-4 text-sm">
      <div>{name}<p className="mt-1 text-xs text-white/60">{state}</p></div>
      {url && kind && kind !== 'text' && <CanvasDownloadButton url={url} project={title} title={name} kind={kind} className="text-[#c6f24b]">{isZh ? '下載' : 'Download'}</CanvasDownloadButton>}
      {kind === 'text' && text && <a onClick={recordOutputDownload} download={`${name}.txt`} href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`} className="text-[#c6f24b]">{isZh ? '下載' : 'Download'}</a>}
    </div>
    {status === 'failed' && <p className="px-4 pb-4 text-xs text-red-300">{formatCanvasJobError(modelId, lastError, isZh)}</p>}
  </article>;
}
