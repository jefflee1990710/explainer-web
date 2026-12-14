'use client';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { listCanvasRevisionsAction, restoreCanvasRevisionAction } from '@/presentation/actions/canvas-history';
import type { CanvasRevisionFailure, CanvasRevisionPage, CanvasRevisionSummary } from '@/model/canvas-history';
import { historySourceLabel } from './canvas-history-labels';
import { CanvasHistoryPreviewDialog } from './canvas-history-preview-dialog';
const button='rounded px-2 py-1 text-sm hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#c6f24b] disabled:opacity-50';
export function CanvasHistoryPanel({canvasId,isZh,refreshKey,onClose,onRestore}:{canvasId:string;isZh:boolean;refreshKey:string;onClose:()=>void;onRestore?:(version:number)=>Promise<{ok:true}|{ok:false;reason:CanvasRevisionFailure}>}) {
 const [page,setPage]=useState<CanvasRevisionPage>({revisions:[],nextBefore:null,currentVersion:1});
 const [busy,setBusy]=useState(false),[error,setError]=useState(false);
 const [selected,setSelected]=useState<CanvasRevisionSummary|null>(null);
 const request=useRef(0), close=useRef<HTMLButtonElement>(null);
 const load=useCallback(async(before?:number)=>{
  const id=++request.current; setBusy(true);setError(false);
  try {const result=await listCanvasRevisionsAction(canvasId,before);if(id!==request.current)return;setPage(p=>({...result,revisions:before?[...p.revisions,...result.revisions]:result.revisions}));}
  catch {if(id===request.current)setError(true);}
  finally {if(id===request.current)setBusy(false);}
 },[canvasId]);
 useEffect(()=>{const initial=setTimeout(()=>void load(),0);return()=>clearTimeout(initial);},[load,refreshKey]);
 useEffect(()=>{close.current?.focus();},[]);
 const date=(s:string)=>new Date(s).toLocaleDateString(isZh?'zh-HK':'en-US');
 const kind={added:isZh?'新增':'Added',changed:isZh?'修改':'Changed',removed:isZh?'移除':'Removed'};
 const restore=async(version:number)=>{
  const result=onRestore?await onRestore(version):await restoreCanvasRevisionAction(canvasId,version);
  if(result.ok) toast.success(isZh?`已套用 V${version}`:`Applied V${version}`);
  return result;
 };
 return <aside aria-label={isZh?'版本紀錄':'History'} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();onClose();}}} className="w-[min(25rem,75vw)] shrink-0 overflow-auto border-l border-white/10 bg-[#0e121a] text-white/85">
  <header className="flex h-12 items-center justify-between border-b border-white/10 px-3 text-sm font-bold"><h2>{isZh?'版本紀錄':'History'}</h2><div className="flex items-center">{/* Icon only; the name stays on the button for assistive tech. */}<button type="button" className={`${button} grid size-7 place-items-center px-0`} disabled={busy} aria-label={isZh?'重新整理':'Refresh'} title={isZh?'重新整理':'Refresh'} onClick={()=>void load()}><RefreshCw className={`h-3.5 w-3.5 ${busy?'animate-spin':''}`} aria-hidden="true" /></button><button ref={close} className={button} aria-label={isZh?'收合版本紀錄':'Close history'} onClick={onClose}>×</button></div></header>
  {error&&<p role="alert" className="p-3 text-sm">{isZh?'無法載入版本紀錄，請重試。':'Could not load history. Please retry.'}</p>}
  <div aria-busy={busy} className="space-y-2 p-3">
   {busy&&!page.revisions.length&&<p role="status">{isZh?'載入中…':'Loading…'}</p>}
   {!busy&&!error&&!page.revisions.length&&<p>{isZh?'尚無版本紀錄':'No versions yet'}</p>}
   {page.revisions.map((r,index)=><Fragment key={r.version}>
    {(index===0||date(page.revisions[index-1].createdAt)!==date(r.createdAt))&&<h3 className="pt-3 text-xs text-white/60">{date(r.createdAt)}</h3>}
    <section className="rounded-lg border border-white/10">
     <button type="button" className={`${button} w-full space-y-1 p-3 text-left`} aria-haspopup="dialog" onClick={()=>setSelected(r)}>
      <span className="flex justify-between font-semibold"><span>V{r.version}</span>{r.version===page.currentVersion&&<span className="text-xs text-[#c6f24b]">{isZh?'目前版本':'Current'}</span>}</span>
      <span className="block text-xs text-white/65">{historySourceLabel(r.source,isZh)} · {new Date(r.createdAt).toLocaleTimeString(isZh?'zh-HK':'en-US')}</span>
      {r.source!=='baseline'&&<span className="block break-all text-xs text-white/65">{r.actor || (isZh?'協作者':'Collaborator')}</span>}
      <span className="block text-xs">{kind.added} {r.counts.added} · {kind.changed} {r.counts.changed} · {kind.removed} {r.counts.removed}</span>
     </button>
    </section>
   </Fragment>)}
   {page.nextBefore!==null&&<button className={`${button} w-full`} disabled={busy} onClick={()=>void load(page.nextBefore!)}>{isZh?'載入更多':'Load more'}</button>}
  </div>
  {selected&&<CanvasHistoryPreviewDialog key={selected.version} canvasId={canvasId} revision={selected} isZh={isZh} onClose={()=>setSelected(null)} onRestore={restore} />}
 </aside>;
}
