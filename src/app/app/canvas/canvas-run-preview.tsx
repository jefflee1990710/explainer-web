'use client';

import { displayModelText } from '@/service/canvas/core/model-display';
import { useState } from 'react';
import type { CanvasNode, CanvasEdge } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { runPreview, type RunMode } from './workspace/run-preview';

// An explicit list keeps the run scoped to the nodes shown in the preview.
export function CanvasRunPreview({nodes, edges, models, locked, isZh, onClose, onRun, variations, upstreamIds, quickMode}: {
  quickMode?: 'reuse' | 'all';
  upstreamIds?: readonly string[];
  variations?: boolean;
  nodes: CanvasNode[]; edges: CanvasEdge[]; models: CanvasModelSpec[]; locked: ReadonlySet<string>;
  isZh: boolean; onClose: () => void; onRun: (ids: string[], all: boolean) => void;
}) {
  const [selected,setMode] = useState<RunMode>('reuse');
  const mode = quickMode ?? selected;
  const t = (zh:string,en:string) => isZh ? zh : en;
  let plan;
  try { plan = runPreview(nodes,edges,models,upstreamIds ? 'all' : mode,locked,upstreamIds); } catch { plan = null; }
  const labels = new Map(nodes.map(n => [n.id,displayModelText(n.data.label || n.data.modelId || n.id)]));
  return <dialog ref={el=>{if(el && !el.open) el.showModal();}} onCancel={onClose} aria-label={t('執行預覽','Run preview')} className="m-auto w-[min(92vw,420px)] rounded-2xl border border-white/15 bg-[#10141c] p-5 text-sm text-white backdrop:bg-black/70">
    <h2 className="mb-3 font-semibold">{variations ? t('生成影片變體','Generate variations') : t('執行工作流','Run workflow')}</h2>
    {quickMode ? <p className="text-xs text-white/70">{quickMode === 'all' ? t('全部重新生成，包含已有的成品。','Regenerate all outputs, including completed ones.') : t('沿用有效成品，依序生成所需的前置步驟與成品。','Reuse current results and run the remaining steps in order.')}</p> : upstreamIds ? <p className="text-xs text-white/70">{t('只重跑下列過期上游、必要中間節點及目前節點。','Run only the listed outdated inputs, required intermediate steps and this node.')}</p> : variations ? <p className="text-xs text-white/70">{t('只執行新節點，沿用輸入並取消固定 seed。原影片和下游連線不變。','Run only new nodes with the same inputs and no fixed seed. The original video and downstream wires stay unchanged.')}</p> : <select className="w-full rounded-lg bg-slate-800 p-2" aria-label={t('執行模式','Run mode')} value={mode} onChange={e=>setMode(e.target.value as RunMode)}>
      <option value="reuse">{t('沿用有效結果','Reuse current outputs')}</option>
      <option value="draft">{t('草稿 · 只跑文字及圖片','Draft · text and images only')}</option>
      <option value="failed">{t('只重試失敗節點','Retry failed only')}</option>
      <option value="all">{t('全部重新生成','Regenerate all')}</option>
    </select>}
    {plan ? <><p className="my-3">{t('執行','Run')} {plan.ids.length} · {t('沿用','Reuse')} {plan.reused}</p>
      <ol className="max-h-[35vh] list-decimal overflow-auto pl-6 text-xs text-white/75">{plan.ids.map(id=><li className="py-1" key={id}>{labels.get(id)}</li>)}</ol>
      <p className="my-2">{t('估計費用','Estimated cost')} ${plan.estimate.toFixed(4)} {plan.variable ? t(`另有 ${plan.variable} 項按用量或未知費用`,`+ ${plan.variable} metered or unpriced`) : ''}</p>
      <p className="text-xs text-white/60">{t('實際費用按執行時的素材、模型與用量計算。','Actual charges depend on inputs, rates and usage at execution.')}</p></> : <p role="alert">{upstreamIds ? t('節點忙碌、鎖定或連線已變更，請重新預覽。','Nodes busy, locked or changed. Preview again.') : t('請先檢查工作流連線。','Check the graph connections first.')}</p>}
    <div className="mt-4 flex justify-end gap-4"><button autoFocus onClick={onClose}>{t('取消','Cancel')}</button><button disabled={!plan?.ids.length} className="rounded-lg bg-[#c6f24b] px-4 py-2 font-semibold text-black disabled:opacity-40" onClick={()=>plan && onRun(plan.ids,mode==='all')}>{t('確認執行','Confirm run')}</button></div>
  </dialog>;
}
