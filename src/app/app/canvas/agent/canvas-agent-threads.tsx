"use client";

import { useEffect, useRef, useState } from 'react';
import { Check, History, Pencil, Pin, PinOff, Plus, Search, X } from 'lucide-react';
import type { CanvasAgentThreadDto } from '@/model/canvas-agent';
import {
  createCanvasAgentThreadAction, listCanvasAgentThreadsAction, loadCanvasAgentThreadAction,
  renameCanvasAgentThreadAction, setCanvasAgentThreadPinnedAction,
} from '@/presentation/actions/canvas-agent-threads';

const icon = 'grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white disabled:opacity-40';

// Highlight a literal substring without interpreting user text as markup or a regex.
export function highlightThreadMatch(text: string, query: string) {
  const needle = query.trim().toLowerCase();
  const i = text.toLowerCase().indexOf(needle);
  if (!needle || i < 0) return text;
  const end = i + needle.length;
  return <>{text.slice(0, i)}<mark className="rounded-sm bg-[#c6f24b]/15 text-[#c6f24b]">{text.slice(i, end)}</mark>{text.slice(end)}</>;
}

export function CanvasAgentThreads({ canvasId, threadId, isZh, disabled, onSwitch, onLoading }: {
  canvasId: string;
  threadId: string;
  isZh: boolean;
  disabled: boolean;
  onSwitch: (id: string, page: Awaited<ReturnType<typeof loadCanvasAgentThreadAction>>) => void;
  onLoading: (busy: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [revision, setRevision] = useState(0);
  const [rows, setRows] = useState<CanvasAgentThreadDto[] | null>(null);
  const [editing, setEditing] = useState('');
  const [title, setTitle] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState(false);
  const locked = working || disabled;
  const history = isZh ? '對話記錄' : 'Chat history';
  const create = isZh ? '新增對話' : 'New chat';
  const rename = isZh ? '重新命名' : 'Rename';
  const search = isZh ? '搜尋標題和訊息' : 'Search titles and messages';
  const failure = isZh ? '無法完成操作，請重試。' : 'Could not complete this action. Try again.';

  useEffect(() => {
    if (!open) return;
    // Ignore a slow response after a new search or dismissal.
    let active = true;
    const timer = setTimeout(() => {
      listCanvasAgentThreadsAction(canvasId, query).then(result => {
        if (active) setRows(result);
      }).catch(() => { if (active) setError(true); });
    }, query ? 250 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [open, canvasId, query, revision]);

  async function switchTo(id?: string) {
    if (locked) return;
    setWorking(true);
    setError(false);
    onLoading(true);
    try {
      const target = id ?? (await createCanvasAgentThreadAction(canvasId)).id;
      const page = await loadCanvasAgentThreadAction(canvasId, target);
      dialog.current?.close();
      onSwitch(target, page);
    } catch { setError(true); }
    finally { setWorking(false); onLoading(false); }
  }

  async function update(row: CanvasAgentThreadDto, newTitle?: string) {
    if (locked) return;
    setWorking(true);
    setError(false);
    try {
      if (newTitle === undefined) await setCanvasAgentThreadPinnedAction(canvasId, row.id, !row.pinned);
      else await renameCanvasAgentThreadAction(canvasId, row.id, newTitle.trim());
      setEditing('');
      setRevision(v => v + 1);
    } catch { setError(true); }
    finally { setWorking(false); }
  }

  return <div className="flex min-w-0 shrink-0 items-center gap-1 text-xs text-white/70">
    <button type="button" disabled={locked} title={history} aria-label={history} aria-haspopup="dialog" className={icon}
      onClick={() => { setRows(null); setError(false); setOpen(true); dialog.current?.showModal(); }}><History className="size-4" /></button>
    <button type="button" disabled={locked} title={create} aria-label={create} className={icon} onClick={() => void switchTo()}><Plus className="size-4" /></button>
    {!open && error && <span role="alert" className="text-red-300">{failure}</span>}
    <dialog ref={dialog} aria-label={history} className="m-auto w-[min(92vw,28rem)] rounded-2xl border border-white/15 bg-[#10141c] p-4 text-white shadow-2xl backdrop:bg-black/70"
      onKeyDown={event => event.stopPropagation()} onCancel={event => { if (working) event.preventDefault(); }}
      onClose={() => { setOpen(false); setQuery(''); setEditing(''); setError(false); }}>
      <div className="mb-3 flex items-center gap-2">
        <h2 className="flex-1 text-sm font-semibold">{history}</h2>
        <button type="button" disabled={locked} className="flex items-center gap-1 rounded-lg bg-[#c6f24b]/10 px-2 py-1.5 text-[#c6f24b] hover:bg-[#c6f24b]/20 disabled:opacity-40" onClick={() => void switchTo()}><Plus className="size-3.5" />{create}</button>
        <button type="button" className={icon} disabled={working} aria-label={isZh ? '關閉' : 'Close'} onClick={() => dialog.current?.close()}><X className="size-4" /></button>
      </div>
      <label className="flex items-center gap-2 rounded-lg border border-white/15 bg-black/20 px-3 focus-within:border-[#c6f24b]/60">
        <Search className="size-4 text-white/40" /><input type="search" aria-label={search} placeholder={search} maxLength={200} disabled={working} value={query}
          onChange={event => { setQuery(event.target.value); setRows(null); setError(false); setEditing(''); }} className="min-w-0 flex-1 py-2 outline-none" />
      </label>
      {error && <button type="button" role="alert" className="mt-3 text-red-300" onClick={() => { setError(false); setRevision(v => v + 1); }}>{failure}</button>}
      <div className="mt-3 max-h-[55dvh] space-y-1 overflow-y-auto overscroll-contain" aria-busy={working || (!rows && !error)}>
        {!rows && !error && <p role="status" className="py-4 text-center text-white/60">{isZh ? '載入中…' : 'Loading…'}</p>}
        {rows?.length === 0 && <p className="py-4 text-center text-white/60">{isZh ? '找不到對話' : 'No chats found'}</p>}
        {rows?.map(row => {
          const active = row.id === threadId;
          const pin = row.pinned ? (isZh ? '取消置頂對話' : 'Unpin chat') : (isZh ? '置頂對話' : 'Pin chat');
          const name = row.title === 'New chat' ? create : row.title;
          return <div key={row.id} className={`flex items-center gap-1 rounded-lg px-2 py-1 ${active ? 'bg-[#c6f24b]/10' : 'hover:bg-white/5'}`}>
            {editing === row.id ? <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={event => { event.preventDefault(); if (title.trim()) void update(row, title); }}>
              <input autoFocus maxLength={100} aria-label={rename} className="min-w-0 flex-1 rounded-md border border-[#c6f24b]/50 bg-black/30 px-2 py-1.5" value={title} disabled={locked} onChange={event => setTitle(event.target.value)} />
              <button type="submit" disabled={locked || !title.trim()} className={icon} aria-label={isZh ? '儲存' : 'Save'}><Check className="size-4" /></button>
              <button type="button" disabled={working} className={icon} aria-label={isZh ? '取消' : 'Cancel'} onClick={() => setEditing('')}><X className="size-4" /></button>
            </form> : <>
              <button type="button" disabled={locked} aria-current={active || undefined} className="min-w-0 flex-1 py-1.5 text-left disabled:opacity-50" onClick={() => void switchTo(row.id)}>
                <span className="flex items-center gap-2"><span className={`min-w-0 flex-1 font-medium ${query ? 'break-words' : 'truncate'} ${active ? 'text-[#c6f24b]' : ''}`}>{highlightThreadMatch(name, query)}</span>
                  <time className="text-[10px] text-white/45" dateTime={row.updatedAt}>{new Date(row.updatedAt).toLocaleDateString(isZh ? 'zh-Hant' : 'en')}</time></span>
                <span className={`mt-0.5 block text-[11px] text-white/55 ${query ? 'break-words' : 'truncate'}`}>{highlightThreadMatch(row.preview, query)}</span>
              </button>
              <button type="button" disabled={locked} className={icon} title={rename} aria-label={`${rename} ${name}`} onClick={() => { setEditing(row.id); setTitle(name); }}><Pencil className="size-3.5" /></button>
              <button type="button" disabled={locked} className={icon} title={pin} aria-label={`${pin} ${name}`} aria-pressed={row.pinned} onClick={() => void update(row)}>{row.pinned ? <PinOff className="size-3.5 text-[#c6f24b]" /> : <Pin className="size-3.5" />}</button>
            </>}
          </div>;
        })}
      </div>
    </dialog>
  </div>;
}
