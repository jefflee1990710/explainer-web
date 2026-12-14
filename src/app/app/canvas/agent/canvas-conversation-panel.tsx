"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { CANVAS_CHAT_LIMIT, type CanvasChatMessage } from '@/model/canvas-conversation';
import { listCanvasChatAction, sendCanvasChatAction } from '@/presentation/actions/canvas-conversation';
import { CANVAS_CHAT_EVENT } from '@/service/canvas/core/realtime';

import { CanvasReviewPanel } from '../canvas-review-panel';
import { CanvasReferenceText } from './canvas-reference-text';
import { CanvasReferenceInput } from './canvas-reference-input';
import type { CanvasGroup, CanvasNode } from '@/model/canvas';

export function CanvasConversationPanel({ canvasId, active, isZh, insert, nodes, groups }: {canvasId:string; active:boolean; isZh:boolean; nodes:readonly CanvasNode[]; groups:readonly CanvasGroup[]; insert?:{reference:string;seq:number}|null}) {
  const [rows,setRows] = useState<CanvasChatMessage[]>([]);
  const [draft,setDraft] = useState('');
  const [sending,setSending] = useState(false);
  const [loading,setLoading] = useState(true);
  const [older,setOlder] = useState(false);
  const [error,setError] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const bottom = useRef(true);
  const lock = useRef(false);
  const merge = useCallback((page:CanvasChatMessage[]) => setRows(prev => {
    const all = new Map(prev.map(m=>[m.id,m]));
    for (const m of page) all.set(m.id,m);
    return [...all.values()].sort((a,b)=>a.id.localeCompare(b.id));
  }),[]);
  useEffect(()=>{
    if (!active) return;
    let alive=true, busy=false, pending=false, first=true;
    const refresh=async()=>{
      if (busy) { pending=true; return; }
      busy=true;
      try {
        const page=await listCanvasChatAction(canvasId);
        if (alive) { merge(page); if(first && page.length===50) setOlder(true); first=false; setError(''); }
      } catch { if(alive) { setRows([]); setError(isZh?'無法讀取協作對話。':'Unable to read this conversation.'); } }
      finally { busy=false; if(alive) { setLoading(false); if(pending) {pending=false; void refresh();} } }
    };
    const notice=(e:Event)=>{if((e as CustomEvent).detail===canvasId) void refresh();};
    const catchUp=()=>{if(document.visibilityState==='visible') void refresh();};
    void refresh();
    window.addEventListener(CANVAS_CHAT_EVENT,notice);
    document.addEventListener('visibilitychange',catchUp);
    const fallback=window.setInterval(catchUp,15000);
    return ()=>{alive=false; clearInterval(fallback); window.removeEventListener(CANVAS_CHAT_EVENT,notice); document.removeEventListener('visibilitychange',catchUp);};
  },[canvasId,active,isZh,merge]);
  useEffect(()=>{if(active && bottom.current && list.current) list.current.scrollTop=list.current.scrollHeight;},[rows,active]);
  async function send() {
    if(lock.current || !draft.trim()) return;
    lock.current=true; setSending(true);
    try { await sendCanvasChatAction(canvasId,draft); setDraft(''); bottom.current=true; window.dispatchEvent(new CustomEvent(CANVAS_CHAT_EVENT,{detail:canvasId})); }
    catch { setError(isZh?'訊息未送出，請再試一次。':'Message not sent. Please try again.'); }
    finally {lock.current=false;setSending(false);}
  }
  return <section hidden={!active} className={active?'flex min-h-0 flex-1 flex-col':'hidden'} aria-label={isZh?'協作對話':'Collab Conversation'}>
    {active && <CanvasReviewPanel key={canvasId} canvasId={canvasId} isZh={isZh} />}
    <div ref={list} className="min-h-0 flex-1 space-y-3 overflow-auto p-3" onScroll={e=>{const el=e.currentTarget;bottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<40;}}>
      {older && rows.length>0 && <button className="text-xs text-[#c6f24b]" onClick={async()=>{try {const page=await listCanvasChatAction(canvasId,rows[0].id); bottom.current=false; merge(page);setOlder(page.length===50);}catch{setError(isZh?'無法載入較早訊息。':'Unable to load older messages.');}}}>{isZh?'載入較早訊息':'Load older messages'}</button>}
      {!rows.length && !error && <p className="text-sm text-white/55">{loading?(isZh?'載入中…':'Loading…'):(isZh?'和這張畫布的成員開始討論。':'Start a conversation with the members of this canvas.')}</p>}
      {rows.map(m=><article key={m.id} className="flex items-start gap-2 text-sm"><span className="relative grid size-7 shrink-0 place-items-center overflow-hidden rounded-full bg-white/10 text-xs">{Array.from(m.name)[0]}{m.avatarUrl && <img src={m.avatarUrl} alt="" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover" onError={e=>{e.currentTarget.hidden=true;}}/>}</span><div className="min-w-0"><strong className="text-xs">{m.name}</strong> <time dateTime={m.createdAt} className="text-[10px] text-white/50">{new Date(m.createdAt).toLocaleString(isZh?'zh-Hant':'en')}</time><p className="whitespace-pre-wrap break-words"><CanvasReferenceText text={m.text} nodes={nodes} groups={groups}/></p></div></article>)}
    </div>
    {error && <p role="alert" className="px-3 text-xs text-red-300">{error}</p>}
    <form className="flex gap-2 border-t border-white/10 p-2" onSubmit={e=>{e.preventDefault();void send();}}><CanvasReferenceInput nodes={nodes} groups={groups} insert={active ? insert : null} onOverflow={()=>setError(isZh?'草稿空間不足，無法加入節點。':'Not enough space to add the node.')} aria-label={isZh?'協作訊息':'Collaboration message'} placeholder={isZh?'傳訊息給畫布成員…':'Message canvas members…'} value={draft} maxLength={CANVAS_CHAT_LIMIT} disabled={sending} onValue={setDraft}/><button disabled={sending||!draft.trim()} className="self-end rounded-lg bg-[#c6f24b] px-3 py-2 text-xs font-bold text-black disabled:opacity-40">{isZh?'送出':'Send'}</button></form>
  </section>;
}
