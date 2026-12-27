import type { ClientSession, Collection } from 'mongodb';
import { z } from 'zod';
import type { CanvasJob } from '@/model/canvas';
import type { CanvasBudget } from '@/model/canvas-budget';
import { roundUsd4, toUsdUnits } from '@/service/billing/usd';

export class CanvasBudgetError extends Error {}
const amount = z.number().finite().nonnegative().refine(value =>
  Number.isSafeInteger(toUsdUnits(value)) && roundUsd4(value) === value);
const limits = z.object({ projectUsd: amount.optional(), flowUsd: amount.optional(), nodeUsd: amount.optional() }).strict();

export function parseCanvasBudget(raw: unknown): CanvasBudget {
  const result = limits.safeParse(raw === undefined ? {} : raw);
  if (!result.success) throw new CanvasBudgetError('畫布預算格式不正確，請輸入非負金額，最多四位小數。');
  return result.data;
}

export function rejectUnboundedCharge(raw: unknown) {
  if (Object.values(parseCanvasBudget(raw)).some(limit => limit !== undefined)) {
    throw new CanvasBudgetError('已設定畫布預算，無法執行沒有固定收費上限的任務。');
  }
}

// The project claim serializes concurrent submissions and changes to the owner's limits.
export async function checkCanvasBudget(raw: unknown, job: CanvasJob, jobs: Collection<CanvasJob>, session: ClientSession, projectHeldUsd = 0) {
  const { projectUsd, flowUsd, nodeUsd } = parseCanvasBudget(raw);
  if (projectUsd === undefined && flowUsd === undefined && nodeUsd === undefined) return;
  // Captions and scene reports have fixed charges despite producing text.
  if (job.tokenCapUsd === undefined && (job.approvedTokenRates || (job.outputKind === 'text' && job.modelId !== 'scro:auto-captions' && job.modelId !== 'ffmpeg:scene-detect'))) rejectUnboundedCharge(raw);
  if (!amount.safeParse(job.chargedUsd).success) throw new CanvasBudgetError('無法確認任務收費，已依畫布預算停止提交。');
  const cost = toUsdUnits(job.chargedUsd);
  if (!cost) return;
  if (nodeUsd !== undefined && cost > toUsdUnits(nodeUsd)) throw new CanvasBudgetError('此任務超過單次節點預算。');
  const checkFlow = flowUsd !== undefined && !!job.flowRunId;
  if (projectUsd === undefined && !checkFlow) return;
  // Include queued and running jobs across all contributors. Refunded charges release capacity.
  const charges = jobs.find({canvasId:job.canvasId, refundedAt:{$exists:false},
    ...(projectUsd === undefined ? {flowRunId:job.flowRunId} : {})},
    {session, projection:{chargedUsd:1,flowRunId:1,_id:0}});
  let project = cost + toUsdUnits(projectHeldUsd), flow = cost;
  for await (const row of charges) {
    if (!amount.safeParse(row.chargedUsd).success) throw new CanvasBudgetError('無法確認歷史收費，已依畫布預算停止提交。');
    project += toUsdUnits(row.chargedUsd);
    if (row.flowRunId === job.flowRunId) flow += toUsdUnits(row.chargedUsd);
  }
  if (projectUsd !== undefined && project > toUsdUnits(projectUsd)) throw new CanvasBudgetError('此任務會超過專案累計預算。');
  if (checkFlow && flow > toUsdUnits(flowUsd)) throw new CanvasBudgetError('此任務會超過本次流程預算。');
}
