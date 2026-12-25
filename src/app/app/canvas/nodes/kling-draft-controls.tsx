'use client';

import { estimateCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';
import type { ModelNodeCardView } from './model-node-card-view';

export function KlingDraftControls({ id, data, spec, isZh, isBusy, isFlowRunning, onUpdateNodeData, onFinalizeDraft }: ModelNodeCardView) {
  const draft = data.klingDraft;
  // Finalization still validates the original take, not the editable duration.
  const confirmedUsd = draft ? estimateCanvasModelCostUsd(spec, { resolution: '1080p', durationSeconds: draft.seconds }) : 0;
  return <div className="col-span-full flex flex-col gap-1.5 text-[11px]">
    <label className="flex flex-col gap-1 text-white/55">{isZh ? '新影片解析度' : 'New render quality'}
      <select className="nodrag cursor-pointer rounded-[8px] border border-white/10 bg-[#0b0e14] px-2 py-1 text-white/90 focus:border-[#c6f24b]/60"
        value={data.resolution ?? '1080p'} disabled={isBusy || isFlowRunning}
        onChange={event => onUpdateNodeData(id, {resolution:event.target.value === '480p' ? '480p' : '1080p'})}>
        <option value="1080p">1080p</option>
        <option value="480p">480p {isZh ? '草稿' : 'draft'}</option>
      </select>
    </label>
    {data.resolution === '480p' && <p className="text-white/55">{isZh ? '定稿會另扣額度。' : 'Finalizing a draft uses additional credits.'}</p>}
    {draft && draft.jobId === data.lastJobId && data.outputUrl && onFinalizeDraft && (
      <button type="button" disabled={isBusy || isFlowRunning} className="nodrag cursor-pointer rounded-[8px] border border-[#c6f24b]/40 bg-[#c6f24b]/10 px-2 py-1.5 font-medium text-[#c6f24b] disabled:opacity-40"
        onClick={() => {
          const message = isZh
            ? `將這份 ${draft.seconds} 秒草稿定稿為 1080p？定稿會另扣額度，沿用原草稿的畫面與提示詞，忽略後續編輯。`
            : `Finalize this ${draft.seconds}s draft at 1080p? This uses additional credits and the original frames and prompt, ignoring later edits.`;
          if (window.confirm(message)) onFinalizeDraft(id, { jobId: draft.jobId, confirmedUsd });
        }}>
        {isZh ? '將此草稿定稿為' : 'Finalize this draft at'} 1080p · {draft.seconds}s
      </button>
    )}
  </div>;
}
