'use client';

import { useId } from 'react';
import { formatUsd } from '@/service/billing/usd';
import { budgetAmounts, type BudgetRecovery } from './workspace/budget-recovery';

// Only a rejected preflight guarantees that no part of the run was charged.
export function CanvasBudgetDialog({ recovery, wallet, isZh, onPlan, onClose, onTopup }: {
  onTopup?: (issue: NonNullable<BudgetRecovery['issue']>) => void;
  recovery: BudgetRecovery; wallet: number; isZh: boolean; onPlan: () => void; onClose: () => void;
}) {
  const title = useId(), description = useId();
  const t = (zh: string, en: string) => isZh ? zh : en;
  const { issue, ids } = recovery;
  const unknown = t('未確定', 'Unknown');
  const rows = [
    [t('所需金額', 'Required'), issue ? `${issue.unbounded ? '≥ ' : ''}${formatUsd(issue.requiredUsd)}` : unknown],
    [t('可用點數', 'Available credits'), formatUsd(issue?.availableUsd ?? wallet)],
    ...(issue?.canvasRemainingUsd == null ? [] : [[t('畫布剩餘預算', 'Canvas budget left'), formatUsd(issue.canvasRemainingUsd)]]),
    ...(issue?.nodeLimitUsd == null ? [] : [[t('每個節點的上限', 'Per-node limit'), formatUsd(issue.nodeLimitUsd)]]),
    [t('差額', 'Shortfall'), issue && !issue.unbounded ? formatUsd(budgetAmounts(issue).shortfall) : unknown],
  ];
  return <dialog ref={el => { if (el && !el.open) el.showModal(); }} onCancel={onClose} aria-labelledby={title} aria-describedby={description}
    className="m-auto max-h-[90dvh] w-[min(92vw,440px)] overflow-auto rounded-2xl border border-white/15 bg-[#10141c] p-5 text-sm text-white backdrop:bg-black/70">
    <h2 id={title} className="text-base font-semibold">{issue ? t('工作流超出可用預算', 'Workflow exceeds budget') : t('工作流因預算不足而停止', 'Workflow blocked by budget')}</h2>
    <p id={description} className="mt-2 text-white/75">{issue ? t('這次執行尚未開始，沒有扣款。', 'This run did not start. No credits were charged.') :
      t(`流程已停止，並非等待中。${ids.length ? `${ids.length} 個節點受阻或失敗。` : ''}已執行的步驟可能已扣款。`, `Stopped, not waiting. ${ids.length ? `${ids.length} blocked or failed. ` : ''}Earlier steps may have been charged.`)}</p>
    <dl className="my-4 space-y-1 rounded-xl bg-white/5 p-3 tabular-nums">{rows.map(([label, value]) => <div key={label} className="flex justify-between gap-2"><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {issue?.unbounded && <p className="mb-2 text-amber-300">{t('有步驟沒有固定收費上限，實際費用未確定。', 'Some steps have no fixed price cap. Final cost is unknown.')}</p>}
    {(issue?.canvasRemainingUsd != null || issue?.nodeLimitUsd != null) && <p className="mb-2 text-white/75">{t('加值不會提高畫布預算上限。', 'Adding credits does not raise the canvas limit.')}</p>}
    <p className="text-white/75">{t('不會自動重試。準備好後，請在 Run Flow 選擇「沿用有效結果」並確認。', 'No automatic retry. When ready, choose “Reuse current outputs” in Run Flow and confirm.')}</p>
    <div className="mt-5 flex flex-wrap items-center justify-end gap-4">
      <button type="button" onClick={onClose}>{t('取消', 'Cancel')}</button>
      {onTopup && issue && !issue.unbounded && issue.nodeLimitUsd == null && issue.requiredUsd > issue.availableUsd &&
        issue.requiredUsd <= (issue.canvasRemainingUsd ?? Infinity)
        ? <button type="button" className="underline" onClick={() => onTopup(issue)}>{t('加值', 'Add credits')}</button>
        : <a href="/app/usage" target="_blank" rel="noopener noreferrer" className="underline">{t('加值', 'Add credits')}</a>}
      <button type="button" autoFocus onClick={onPlan} className="rounded-lg bg-[#c6f24b] px-4 py-2 font-semibold text-black">{t('請 AI 降低成本', 'Ask AI to reduce cost')}</button>
    </div>
  </dialog>;
}
