"use client";

import { formatCanvasJobError } from '../format-canvas-job-error';
import { CanvasAgentNodeLink } from './canvas-agent-node-link';
import { useEffect, useRef, useState } from 'react';
import type { CanvasNode } from '@/model/canvas';
import { completedReviewTargets } from './completed-review-targets';
import type { CanvasAgentExecutionQuote } from '@/model/canvas-agent';
import type { confirmCanvasAgentExecutionAction } from '@/presentation/actions/canvas-agent';

// A dedicated human-only gate; no effect or chat answer can click Confirm.
export function CanvasAgentExecutionConfirmation({nodes,onReview,onConfirm,messageId,quote:initialQuote,confirmed=false,disabled,isZh}:{nodes?:readonly CanvasNode[];onReview?:(ids:string[])=>void;onConfirm:(messageId:string,quoteId:string,ids:string[])=>ReturnType<typeof confirmCanvasAgentExecutionAction>;messageId:string;quote:CanvasAgentExecutionQuote;confirmed?:boolean;disabled:boolean;isZh:boolean}) {
  const [quote,setQuote]=useState(initialQuote);
  const [done,setDone]=useState(confirmed);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  const [uncertain, setUncertain] = useState(false);
  const lock=useRef(false);
  const [review,setReview]=useState(true);
  const previousJobs=useRef<Map<string,string | undefined> | null>(null);
  useEffect(() => {
    if (!done || !previousJobs.current || !nodes || !onReview || disabled) return;
    const targets = completedReviewTargets(previousJobs.current, nodes);
    if (!targets) return;
    previousJobs.current = null;
    if (targets.length) onReview(targets);
  }, [done, nodes, onReview, disabled]);
  const confirm=async()=>{
    if(lock.current || done) return;
    lock.current=true; setPending(true); setError('');
    try {
      const result=await onConfirm(messageId,quote.id,quote.nodes.filter(node => node.willRun).map(node => node.id));
      if(result.ok) {
        if (review && nodes && onReview) previousJobs.current = new Map(quote.nodes.filter(n => n.willRun)
          .map(n => [n.id, nodes.find(node => node.id === n.id)?.data.lastJobId]));
        setDone(true);
      }
      else if (result.quote) {
        setQuote(result.quote);
        setError(isZh ? '請檢查更新後的執行範圍與輸入，再確認。' : 'Review the updated scope and inputs before confirming.');
      } else {
        setUncertain(result.error === 'SUBMISSION_UNKNOWN');
        setError(formatCanvasJobError(undefined, result.error, isZh));
      }
    } catch {
      setUncertain(true);
      setError(formatCanvasJobError(undefined, 'SUBMISSION_UNKNOWN', isZh));
    }
    finally {lock.current=false;setPending(false);}
  };
  return <section className="my-2 space-y-2 rounded-xl border border-[#c6f24b]/30 bg-white/5 p-3 text-xs" aria-label={isZh?'執行確認':'Execution confirmation'}>
    <h3 className="font-semibold text-white">{isZh?'確認執行範圍':'Confirm execution scope'}</h3>
    <p className="text-white/60">{isZh?'確認後會先執行上游節點，再更新下游節點。':'After confirmation, upstream nodes run first, followed by the nodes that depend on them.'}</p>
    {quote.nodes.some(node => node.willRun) && <p>{isZh ? '執行付費節點會依用量扣除點數。' : 'Running paid nodes uses credits based on usage.'}</p>}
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
    {quote.blockers.map((b,i)=><p key={i} className="text-amber-300">{formatCanvasJobError(undefined, b, isZh)}</p>)}
    {onReview && !done && <label className="flex items-center gap-2 text-white/75">
      <input type="checkbox" className="accent-[#c6f24b]" checked={review} disabled={pending || disabled} onChange={event=>setReview(event.target.checked)} />
      {isZh ? '完成後在此對話自動檢查最多 4 個圖片或影片輸出' : 'Review up to 4 image or video outputs in this chat on completion'}
    </label>}
    {error?<p role="alert" className="text-amber-300">{error}</p>:null}
    <button type="button" disabled={disabled||pending||done||uncertain||quote.blockers.length>0||!quote.nodes.some(node => node.willRun)} onClick={()=>void confirm()} className="rounded-lg bg-[#c6f24b] px-3 py-2 font-semibold text-black disabled:opacity-40">{done?(isZh?'已提交執行':'Submitted'):pending?(isZh?'重新驗證中…':'Revalidating…'):(isZh?'確認並執行':'Confirm and run')}</button>
  </section>;
}
