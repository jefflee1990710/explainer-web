import type { CanvasProject } from '@/model/canvas';
import type { AppUser } from '@/model/user';
import { canvasJobsCollection, usersCollection } from '@/dao';
import { applyTrialSpend, resolveUserUsdBalance } from '@/service/billing/credit-balance';
import { hasUnlimitedCredits } from '@/service/billing/unlimited-credits';
import { addUsd, subUsd, roundUsd4 } from '@/service/billing/usd';
import { parseCanvasBudget } from '@/service/canvas/execution/jobs/budget';

export type PlanningBudget = {
  walletUsd: number | 'unlimited';
  spentUsd: number;
  projectRemainingUsd?: number;
  flowUsd?: number;
  nodeUsd?: number;
};

// Match job submission: active trial first, bonus already included in the paid balance.
export function planningBudget(user: AppUser | null, limits: unknown, spentUsd: number, now = new Date()): PlanningBudget {
  const { projectUsd, flowUsd, nodeUsd } = parseCanvasBudget(limits);
  const wallet = user && resolveUserUsdBalance(user);
  const trial = wallet && applyTrialSpend(wallet, wallet.trialCreditUsd ?? 0, user?.trialExpiresAt, now).trialSpentUsd;
  return {
    walletUsd: hasUnlimitedCredits(user?.email) ? 'unlimited' : Math.max(0, addUsd(wallet?.creditUsd ?? 0, trial ?? 0)),
    spentUsd, flowUsd, nodeUsd,
    projectRemainingUsd: projectUsd === undefined ? undefined : Math.max(0, subUsd(projectUsd, spentUsd)),
  };
}

// Only the authenticated initiator's wallet, but all contributors' outstanding charges.
export async function readPlanningBudget(userId: string, project: CanvasProject & { executionBudget?: unknown }) {
  const [users, jobs] = await Promise.all([usersCollection(), canvasJobsCollection()]);
  const [user, totals] = await Promise.all([
    users.findOne({ clerkUserId: userId }, { projection: { email: 1, creditUsd: 1, credits: 1, trialCreditUsd: 1, trialExpiresAt: 1 } }),
    jobs.aggregate<{ spent: number; invalid: number }>([
      { $match: { canvasId: project._id, refundedAt: { $exists: false } } },
      { $group: { _id: null, spent: { $sum: '$chargedUsd' }, invalid: { $sum: { $cond: [
        { $and: [{ $isNumber: '$chargedUsd' }, { $gte: ['$chargedUsd', 0] }] }, 0, 1,
      ] } } } },
    ]).next(),
  ]);
  if (totals && (totals.invalid || !Number.isFinite(totals.spent))) throw new Error('Canvas spend unavailable');
  const { reservedUsd } = await import('@/service/canvas/execution/flow/reservations');
  const held = await reservedUsd(userId,project._id);
  const budget = planningBudget(user, project.executionBudget, roundUsd4(totals?.spent ?? 0));
  if (budget.walletUsd !== 'unlimited') budget.walletUsd = Math.max(0,subUsd(budget.walletUsd,held.wallet));
  if (budget.projectRemainingUsd !== undefined) budget.projectRemainingUsd = Math.max(0,subUsd(budget.projectRemainingUsd,held.canvas));
  return budget;
}
