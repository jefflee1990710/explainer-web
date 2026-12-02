"use client";

import { useRef, useState } from 'react';
import type { CanvasAgentExecutionQuote } from '@/model/canvas-agent';
import { formatTextTokenRate } from '@/service/canvas/catalog/text-token-price';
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
    <h3 className="font-semibold text-white">{isZh?'確認執行範圍與費用':'Confirm execution scope and cost'}</h3>
    <p className="text-white/60">{isZh?'只執行以下節點，不會自動加入上游或下游。費用由按下確認的帳號支付。':'Only the nodes below; no implicit upstream or downstream. The confirming account pays.'}</p>
    <ul className="space-y-1">{quote.nodes.map(n=><li key={n.id} className="break-all text-white/80">{n.label} <span className="text-white/40">({n.id})</span> — {!n.willRun?(isZh?'沿用現有輸出':'Reuse output'):n.tokenRates?`${formatTextTokenRate(n.tokenRates,isZh)} (${isZh?'用量未知，按此單價計費':'unknown usage, billed at these rates'})`:n.costUsd===null?(isZh?'費用未知，按實際用量計費':'Unknown, billed by actual usage'):`$${n.costUsd.toFixed(4)} USD Credit`}</li>)}</ul>
    <p className="font-medium text-[#c6f24b]">{isZh?'預估合計':'Estimated total'}: ${quote.totalUsd.toFixed(4)} USD Credit{quote.unknownPrice?(isZh?' + 未知費用（不是免費）':' + unknown costs (not free)'):''}</p>
    <p className="text-white/40">{isZh?'估價有效至':'Quote expires'}: {new Date(quote.expiresAt).toLocaleTimeString()}</p>
    {quote.blockers.map((b,i)=><p key={i} className="text-amber-300">{b}</p>)}
    {error?<p role="alert" className="text-amber-300">{error}</p>:null}
    <button type="button" disabled={disabled||pending||done||quote.blockers.length>0} onClick={()=>void confirm()} className="rounded-lg bg-[#c6f24b] px-3 py-2 font-semibold text-black disabled:opacity-40">{done?(isZh?'已提交執行':'Submitted'):pending?(isZh?'重新驗證中…':'Revalidating…'):(isZh?'確認並執行（可能扣款）':'Confirm and run (may charge)')}</button>
  </section>;
}
