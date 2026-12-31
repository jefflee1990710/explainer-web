import type { CanvasProject } from '@/model/canvas';
import type { AppUser } from '@/model/user';
import { canvasJobsCollection } from '@/dao';
import { applyTrialSpend, resolveUserUsdBalance } from '@/service/billing/credit-balance';
import { hasUnlimitedCredits } from '@/service/billing/unlimited-credits';
import { addUsd, subUsd, roundUsd4 } from '@/service/billing/usd';
import { parseCanvasBudget } from '@/service/canvas/execution/jobs/budget';

export type PlanningBudget = {
  spentUsd: number;
  projectRemainingUsd?: number;
  flowUsd?: number;
  nodeUsd?: number;
};

export type ExecutionBudget = PlanningBudget & { walletUsd: number | 'unlimited' };

function canvasBudget(limits: unknown, spentUsd: number): PlanningBudget {
  const { projectUsd, flowUsd, nodeUsd } = parseCanvasBudget(limits);
  return {
    spentUsd, flowUsd, nodeUsd,
    projectRemainingUsd: projectUsd === undefined ? undefined : Math.max(0, subUsd(projectUsd, spentUsd)),
  };
}

// Match job submission: active trial first, bonus already included in the paid balance.
export function executionBudget(user: AppUser | null, limits: unknown, spentUsd: number, now = new Date()): ExecutionBudget {
  const wallet = user && resolveUserUsdBalance(user);
  const trial = wallet && applyTrialSpend(wallet, wallet.trialCreditUsd ?? 0, user?.trialExpiresAt, now).trialSpentUsd;
  return {
    ...canvasBudget(limits, spentUsd),
    walletUsd: hasUnlimitedCredits(user?.email) ? 'unlimited' : Math.max(0, addUsd(wallet?.creditUsd ?? 0, trial ?? 0)),
  };
}

export async function readPlanningBudget(project: CanvasProject & { executionBudget?: unknown }) {
  const jobs = await canvasJobsCollection();
  const totals = await jobs.aggregate<{ spent: number; invalid: number }>([
    { $match: { canvasId: project._id, refundedAt: { $exists: false } } },
    { $group: { _id: null, spent: { $sum: '$chargedUsd' }, invalid: { $sum: { $cond: [
      { $and: [{ $isNumber: '$chargedUsd' }, { $gte: ['$chargedUsd', 0] }] }, 0, 1,
    ] } } } },
  ]).next();
  if (totals && (totals.invalid || !Number.isFinite(totals.spent))) throw new Error('Canvas spend unavailable');
  const budget = canvasBudget(project.executionBudget, roundUsd4(totals?.spent ?? 0));
  if (budget.projectRemainingUsd !== undefined) {
    const { reservedUsd } = await import('@/service/canvas/execution/flow/reservations');
    const held = await reservedUsd(null, project._id);
    budget.projectRemainingUsd = Math.max(0, subUsd(budget.projectRemainingUsd, held.canvas));
  }
  return budget;
}
