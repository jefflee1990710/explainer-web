import type { CanvasFlowRunDto } from '@/model/canvas-dto';
import type { CanvasNode, CanvasEdge } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { formatUsd, subUsd, toUsdUnits } from '@/service/billing/usd';
import { runPreview } from './run-preview';

import { textCeiling } from '@/service/canvas/catalog/text-token-price';
export type BudgetIssue = import('@/model/canvas-budget').CanvasBudgetIssue;
export type BudgetRecovery = { ids: string[]; issue: BudgetIssue; runId?: never } | { ids: string[]; runId: string; issue?: never };

export function terminalBudget(run?: CanvasFlowRunDto): BudgetRecovery | null {
  if (run?.status !== 'failed' || !run.creditBlocked) return null;
  return { runId: run.flowRunId, ids: [...new Set([...run.failedNodeIds, ...(run.blockedNodeIds ?? [])])] };
}

export function budgetAmounts(issue: BudgetIssue) {
  const limit = Math.max(0, Math.min(issue.availableUsd, issue.canvasRemainingUsd ?? Infinity));
  return { limit, shortfall: Math.max(0, subUsd(issue.requiredUsd, limit)) };
}

export function budgetPrompt(recovery: BudgetRecovery, wallet: number, zh: boolean) {
  const limit = formatUsd(recovery.issue ? budgetAmounts(recovery.issue).limit : wallet);
  const targets = recovery.ids.slice(0, 25).map(id => `[node:${id}]`).join(' ');
  const scope = recovery.ids.length > 25 ? `${targets} …` : targets;
  return zh
    ? `請先擬定降低工作流成本的方案，預算上限為 ${limit} USD。保留已完成且有效的輸出及原本目標，只調整未完成的步驟。保留原本片長，優先比較混合 AI 影片、圖片運鏡及文字動畫；更換指定模型或降低畫質須先徵得同意，列出調整前後的估算及無法確定的費用。若無法符合預算，請說明取捨。等我核准，不要執行。${scope}`
    : `Plan how to reduce workflow cost to fit ${limit} USD. Keep valid completed outputs and the original goal. Preserve total duration. Compare generated shots with stills, camera motion and animated text. Ask before changing requested models or quality. Show before/after estimates, unbounded costs and trade-offs if the budget is infeasible. Wait for approval; do not run. ${scope}`;
}

// Compare the same models' scope, ignoring cache/status changes and unknown prices.
export function scopeCost(ids: string[], nodes: CanvasNode[], edges: CanvasEdge[], models: readonly CanvasModelSpec[]) {
  if (!ids.length) return null;
  try {
    const plan = runPreview(nodes, edges, models, 'all', new Set(), ids);
    let total = toUsdUnits(plan.estimate), unknown = plan.variable;
    for (const id of plan.ids) {
      const data = nodes.find(node=>node.id===id)?.data;
      const spec = models.find(model=>model.id===data?.modelId);
      if (spec?.category !== 'text') continue;
      total += toUsdUnits(textCeiling(spec.id,data?.prompt));
      unknown--;
    }
    return unknown ? null : total;
  } catch { return null; }
}

export function reducedScope(before: number | null, after: number | null) {
  return before !== null && after !== null && after < before;
}
