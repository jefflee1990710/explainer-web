'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Crosshair, Search, X } from 'lucide-react';
import { formatCanvasJobError } from './format-canvas-job-error';
import { searchNodes, statusColors, type NodeFilter, type NodeIndex, type NodeRow } from './node-navigator';

import { CanvasNodeWaitDetails } from './canvas-node-wait-details';

export function CanvasNodeNavigator({ index, isZh, onFocus, onRetry, onClose, onResolveWait }: {
  onResolveWait?: (nodeId: string, runAnyway: boolean) => void;
  index: NodeIndex; isZh: boolean; onFocus: (rows: NodeRow[]) => void;
  onRetry?: (id: string) => Promise<void>; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [filter, setFilter] = useState<NodeFilter>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const rows = searchNodes(index.rows, filter, query);
  const active = Math.max(0, rows.findIndex(row => row.id === selected));
  const labels = isZh
    ? { all: '全部', attention: '需要處理', waiting: '等待中', running: '執行中', queued: '排隊中', failed: '失敗', outdated: '已過期', completed: '已完成', idle: '閒置' }
    : { all: 'All', attention: 'Needs attention', waiting: 'Waiting', running: 'Running', queued: 'Queued', failed: 'Failed', outdated: 'Outdated', completed: 'Completed', idle: 'Idle' };
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    input.current?.focus();
    return () => el.close();
  }, []);
  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, listId, query, filter]);
  const go = (targets: NodeRow[]) => { onClose(); onFocus(targets); };
  return <dialog ref={dialog} aria-label={isZh ? '節點導覽' : 'Node navigator'} onCancel={onClose}
    onClick={e => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={e => e.stopPropagation()}
    className="m-auto w-[min(38rem,94vw)] rounded-2xl border border-white/15 bg-[#10141c] text-white shadow-2xl backdrop:bg-black/60">
    <div className="flex max-h-[80dvh] flex-col">
      <div className="flex items-center gap-3 border-b border-white/10 p-4">
        <Search className="size-4 shrink-0 text-white/50" />
        <input ref={input} aria-label={isZh ? '搜尋畫布節點' : 'Search canvas nodes'} value={query}
          placeholder={isZh ? '搜尋名稱、模型、群組、提示詞或 ID' : 'Search name, model, group, prompt or ID'}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none" onChange={e => { setQuery(e.target.value); setSelected(''); }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing || !rows.length) return;
            if (e.key === 'Enter') { e.preventDefault(); go([rows[active]]); }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setSelected(rows[(active + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length].id);
            }
          }} />
        <button type="button" aria-label={isZh ? '關閉' : 'Close'} onClick={onClose}><X className="size-4" /></button>
      </div>
      <div className="flex flex-wrap gap-1 p-3">
        {(['all','attention','running','queued','waiting','failed','outdated','completed'] as const).map(key => <button type="button" key={key}
          aria-pressed={filter === key} onClick={() => { setFilter(key); setSelected(''); input.current?.focus(); }}
          className="rounded-lg px-2 py-1.5 text-xs text-white/65 hover:bg-white/10 aria-pressed:bg-[#c6f24b]/10 aria-pressed:text-[#c6f24b]">
          {labels[key]} {key === 'all' ? index.rows.length : index.counts[key]}</button>)}
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-3 pb-2">
        {!rows.length && <p className="p-6 text-center text-sm text-white/55">{isZh ? '沒有符合的節點' : 'No matching nodes'}</p>}
        {rows.map((row, i) => {
          const wait = index.waits?.get(row.id);
          return <div key={row.id} id={`${listId}-${i}`} className={`flex flex-wrap items-center gap-x-2 rounded-lg px-3 hover:bg-white/5 ${active === i ? 'bg-white/10' : ''}`}>
          <button type="button" onClick={() => go([row])} title={row.id} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left">
            <span className="size-2 shrink-0 rounded-full" style={{ background: statusColors[row.status] ?? '#94a3b8' }} />
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{row.name}</span>
              <span className="block truncate text-xs text-white/50">{[row.group?.title, row.model, row.id].filter(Boolean).join(' · ')}</span>
              {row.status === 'failed' && row.error && <span className="line-clamp-2 text-xs text-rose-200">{formatCanvasJobError(row.modelId, row.error, isZh)}</span>}
            </span><span className="text-xs text-white/65" style={{ color: statusColors[row.status] }}>{labels[row.status]}</span>
          </button>
          {row.retry && <button type="button" disabled={!onRetry} className="rounded-md bg-white/10 px-2 py-1 text-xs text-[#c6f24b] disabled:opacity-40"
            onClick={() => {
              if (!onRetry || !window.confirm(isZh ? `重試「${row.name}」？將依用量扣除 credits。` : `Retry “${row.name}”? Credits will be charged based on usage.`)) return;
              onClose(); void onRetry(row.id);
            }}>{isZh ? '重試' : 'Retry'}</button>}
          {wait && <CanvasNodeWaitDetails wait={wait} nodeId={row.id} byId={index.byId} isZh={isZh} onFocus={go}
            onResolveWait={onResolveWait && ((id, runAnyway) => { onClose(); onResolveWait(id, runAnyway); })} />}
        </div>;
        })}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-white/10 p-3 text-xs text-white/60">
        <span aria-live="polite">{rows.length ? `${active + 1}/${rows.length} · ${rows[active].name}` : '0'}</span>
        {!!index.running.length && <button type="button" onClick={() => go(index.running)} className="flex shrink-0 items-center gap-1 text-[#c6f24b]"><Crosshair className="size-4" />{isZh ? '定位所有執行中節點' : 'Focus running nodes'}</button>}
      </div>
    </div>
  </dialog>;
}
