'use client';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { getCanvasRevisionAction, listCanvasRevisionsAction } from '@/presentation/actions/canvas-history';
import type { CanvasRevisionDetail, CanvasRevisionPage, HistoryValue } from '@/model/canvas-history';
import { historyFieldLabel } from './canvas-history-labels';
const button='rounded px-2 py-1 text-sm hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#c6f24b] disabled:opacity-50';
const value=(v:HistoryValue|undefined)=>v===undefined?'—':typeof v==='string'?v:JSON.stringify(v,null,2);
export function CanvasHistoryPanel({canvasId,isZh,refreshKey,onClose}:{canvasId:string;isZh:boolean;refreshKey:string;onClose:()=>void}) {
 const [page,setPage]=useState<CanvasRevisionPage>({revisions:[],nextBefore:null,currentVersion:1});
 const [busy,setBusy]=useState(false),[error,setError]=useState(false);
 const [expanded,setExpanded]=useState<number|null>(null),[detail,setDetail]=useState<CanvasRevisionDetail|null>(null);
 const [detailBusy,setDetailBusy]=useState(false),[detailError,setDetailError]=useState(false);
 const request=useRef(0), detailRequest=useRef(0), close=useRef<HTMLButtonElement>(null);
 const load=useCallback(async(before?:number)=>{
  const id=++request.current; setBusy(true);setError(false);
  try {const result=await listCanvasRevisionsAction(canvasId,before);if(id!==request.current)return;setPage(p=>({...result,revisions:before?[...p.revisions,...result.revisions]:result.revisions}));}
  catch {if(id===request.current)setError(true);}
  finally {if(id===request.current)setBusy(false);}
 },[canvasId]);
 useEffect(()=>{const initial=setTimeout(()=>void load(),0);return()=>clearTimeout(initial);},[load,refreshKey]);
 useEffect(()=>{close.current?.focus();},[]);
 const expand=async(version:number)=>{
  const id=++detailRequest.current;
  if(expanded===version){setExpanded(null);setDetail(null);return;}
  setExpanded(version);setDetail(null);setDetailBusy(true);setDetailError(false);
  try {const result=await getCanvasRevisionAction(canvasId,version);if(id===detailRequest.current)setDetail(result);}
  catch {if(id===detailRequest.current)setDetailError(true);}
  finally {if(id===detailRequest.current)setDetailBusy(false);}
 };
 const date=(s:string)=>new Date(s).toLocaleDateString(isZh?'zh-HK':'en-US');
 const kind={added:isZh?'新增':'Added',changed:isZh?'修改':'Changed',removed:isZh?'移除':'Removed'};
 const sources={manual:isZh?'手動編輯':'Manual edit',assistant:isZh?'AI 助手':'AI assistant',collaboration:isZh?'協作編輯':'Collaborative edit',generation:isZh?'生成結果':'Generated result',baseline:isZh?'初始版本':'Initial version'};
 return <aside aria-label={isZh?'版本紀錄':'History'} onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();onClose();}}} className="w-[min(25rem,75vw)] shrink-0 overflow-auto border-l border-white/10 bg-[#0e121a] text-white/85">
  <header className="flex h-12 items-center justify-between border-b border-white/10 px-3 text-sm font-bold"><h2>{isZh?'版本紀錄':'History'}</h2><div><button className={button} disabled={busy} onClick={()=>void load()}>{isZh?'重新整理':'Refresh'}</button><button ref={close} className={button} aria-label={isZh?'收合版本紀錄':'Close history'} onClick={onClose}>×</button></div></header>
  {error&&<p role="alert" className="p-3 text-sm">{isZh?'無法載入版本紀錄，請重試。':'Could not load history. Please retry.'}</p>}
  <div aria-busy={busy} className="space-y-2 p-3">
   {busy&&!page.revisions.length&&<p role="status">{isZh?'載入中…':'Loading…'}</p>}
   {!busy&&!error&&!page.revisions.length&&<p>{isZh?'尚無版本紀錄':'No versions yet'}</p>}
   {page.revisions.map((r,index)=><Fragment key={r.version}>
    {(index===0||date(page.revisions[index-1].createdAt)!==date(r.createdAt))&&<h3 className="pt-3 text-xs text-white/60">{date(r.createdAt)}</h3>}
    <section className="rounded-lg border border-white/10">
     <button className={`${button} w-full space-y-1 p-3 text-left`} aria-expanded={expanded===r.version} aria-controls={`revision-${r.version}`} onClick={()=>void expand(r.version)}>
      <span className="flex justify-between font-semibold"><span>V{r.version}</span>{r.version===page.currentVersion&&<span className="text-xs text-[#c6f24b]">{isZh?'目前版本':'Current'}</span>}</span>
      <span className="block text-xs text-white/65">{sources[r.source]} · {new Date(r.createdAt).toLocaleTimeString(isZh?'zh-HK':'en-US')}</span>
      {r.source!=='baseline'&&<span className="block break-all text-xs text-white/65">{r.actor || (isZh?'協作者':'Collaborator')}</span>}
      <span className="block text-xs">{kind.added} {r.counts.added} · {kind.changed} {r.counts.changed} · {kind.removed} {r.counts.removed}</span>
     </button>
     {expanded===r.version&&<div id={`revision-${r.version}`} className="space-y-3 border-t border-white/10 p-3 text-xs" aria-busy={detailBusy}>
      {detailBusy&&<p role="status">{isZh?'載入差異…':'Loading changes…'}</p>}
      {detailError&&<p role="alert">{isZh?'無法載入差異，請收合後重試。':'Could not load changes. Collapse and retry.'}</p>}
      {detail?.detailsTruncated&&<p role="status">{isZh?'變更內容過大，無法顯示詳細差異。版本摘要已保留。':'Changes are too large to display. The version summary is preserved.'}</p>}
       {detail&&!detail.detailsTruncated&&!detail.changes.length&&<p>{isZh?'此為紀錄開始時的基準版本。':'This is the baseline when history began.'}</p>}
      {detail?.changes.map((c,i)=><div key={i}><p className="break-all font-semibold">{kind[c.kind]} · {historyFieldLabel(c.path,isZh)}</p><p className="mt-2 text-white/60">{isZh?'變更前':'Before'}</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-black/20 p-2">{value(c.before)}</pre><p className="mt-2 text-white/60">{isZh?'變更後':'After'}</p><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-black/20 p-2">{value(c.after)}</pre></div>)}
     </div>}
    </section>
   </Fragment>)}
   {page.nextBefore!==null&&<button className={`${button} w-full`} disabled={busy} onClick={()=>void load(page.nextBefore!)}>{isZh?'載入更多':'Load more'}</button>}
  </div>
 </aside>;
}
