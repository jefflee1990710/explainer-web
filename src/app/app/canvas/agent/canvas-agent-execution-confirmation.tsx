"use client";

import { CanvasAgentNodeLink } from './canvas-agent-node-link';
import { useRef, useState } from 'react';
import type { CanvasAgentExecutionQuote } from '@/model/canvas-agent';
import type { confirmCanvasAgentExecutionAction } from '@/presentation/actions/canvas-agent';

// A dedicated human-only gate; no effect or chat answer can click Confirm.
export function CanvasAgentExecutionConfirmation({onConfirm,messageId,quote:initialQuote,confirmed=false,disabled,isZh}:{onConfirm:(messageId:string,quoteId:string)=>ReturnType<typeof confirmCanvasAgentExecutionAction>;messageId:string;quote:CanvasAgentExecutionQuote;confirmed?:boolean;disabled:boolean;isZh:boolean}) {
  const [quote,setQuote]=useState(initialQuote);
  const [done,setDone]=useState(confirmed);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  const lock=useRef(false);
  const confirm=async()=>{
    if(lock.current || done) return;
    lock.current=true; setPending(true); setError('');
    try {
      const result=await onConfirm(messageId,quote.id);
      if(result.ok) setDone(true);
      else { setError(result.error); if('quote' in result && result.quote) setQuote(result.quote); }
    } catch {setError(isZh?'確認失敗，請重試。':'Confirmation failed. Please retry.');}
    finally {lock.current=false;setPending(false);}
  };
  return <section className="my-2 space-y-2 rounded-xl border border-[#c6f24b]/30 bg-white/5 p-3 text-xs" aria-label={isZh?'執行確認':'Execution confirmation'}>
    <h3 className="font-semibold text-white">{isZh?'確認執行範圍':'Confirm execution scope'}</h3>
    <p className="text-white/60">{isZh?'確認後會先執行上游節點，再更新下游節點。':'After confirmation, upstream nodes run first, followed by the nodes that depend on them.'}</p>
    <ul className="space-y-1">
      {/* Reused outputs stay outside the list of nodes that need updating. */}
      {quote.nodes.filter(node => node.willRun).map(node => (
        <li key={node.id} className="break-all text-white/80">
          <CanvasAgentNodeLink ids={[node.id]}>{node.label}</CanvasAgentNodeLink>{node.label !== node.id && <span className="text-white/40"> ({node.id})</span>}
          {' — '}{quote.request.mode === 'rerun' ? (isZh ? '重新執行' : 'Rerun') : (isZh ? '執行' : 'Run')}
        </li>
      ))}
    </ul>
    {!quote.nodes.some(node => node.willRun) && <p className="text-white/60">{isZh ? '所有節點已是最新版本。' : 'All nodes are up to date.'}</p>}
    {quote.blockers.map((b,i)=><p key={i} className="text-amber-300">{b}</p>)}
    {error?<p role="alert" className="text-amber-300">{error}</p>:null}
    <button type="button" disabled={disabled||pending||done||quote.blockers.length>0||!quote.nodes.some(node => node.willRun)} onClick={()=>void confirm()} className="rounded-lg bg-[#c6f24b] px-3 py-2 font-semibold text-black disabled:opacity-40">{done?(isZh?'已提交執行':'Submitted'):pending?(isZh?'重新驗證中…':'Revalidating…'):(isZh?'確認並執行':'Confirm and run')}</button>
  </section>;
}
