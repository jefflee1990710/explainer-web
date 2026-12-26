import { refundCanvasSpend } from '@/service/billing/canvas-receipt';
import { canvasJobsCollection, usersCollection } from '@/dao';
import { getClientPromise } from '@/dao/mongo';
import type { CanvasJob } from '@/model/canvas';
import type { AppUser } from '@/model/user';
import { reverseConsumeCommission } from '@/service/affiliate/engine';
import { resolveUserUsdBalance } from '@/service/billing/credit-balance';
import { walletConcurrencyFilter } from '@/service/billing/credits';
import { hasUnlimitedCredits } from '@/service/billing/unlimited-credits';
import { addUsd, roundUsd4, toUsdUnits } from '@/service/billing/usd';

export type AudioSettlementTransaction = {
  refundReceipt?(delta: number, key: string): Promise<number | null>;
  findJob(): Promise<CanvasJob | null>;
  findUser(): Promise<AppUser | null>;
  settle(current: CanvasJob, cost: number, spendEventKey: string, now: Date): Promise<boolean>;
  refund(user: AppUser, patch: Partial<AppUser>): Promise<boolean>;
};
type Transact = <T>(work: (tx: AudioSettlementTransaction) => Promise<T>) => Promise<T>;

// Read the durable charge on every transaction retry; cancellation writes the same job.
export async function commitCanvasAudioSettlement(job: CanvasJob, cost: number, transact: Transact) {
  if (!Number.isFinite(cost) || cost < 0 || !Number.isFinite(job.chargedUsd) ||
      job.chargedUsd < 0 || cost > job.chargedUsd) {
    throw new Error('音訊收費不得超過預扣金額');
  }
  const actualCost = roundUsd4(cost);
  return transact(async tx => {
    const current = await tx.findJob();
    if (!current || current.clerkUserId !== job.clerkUserId ||
        !current.canvasId.equals(job.canvasId) || current.nodeId !== job.nodeId ||
        current.refundedAt !== undefined || !['queued', 'running'].includes(current.status)) {
      throw new Error('音訊任務已退款或取消');
    }
    const spendEventKey = current.spendEventKey ?? `canvas:${job._id.toHexString()}`;
    if (!Number.isFinite(current.chargedUsd) || current.chargedUsd < 0 ||
        toUsdUnits(current.chargedUsd) < toUsdUnits(actualCost) ||
        toUsdUnits(current.chargedUsd) > toUsdUnits(job.chargedUsd)) {
      throw new Error('音訊任務收費與預扣金額不符');
    }
    const delta = addUsd(current.chargedUsd, -actualCost);
    if (toUsdUnits(delta) === 0) return { spendEventKey, refundedUsd: 0 };

    const user = await tx.findUser();
    if (!user) throw new Error('找不到音訊付款帳戶');
    const now = new Date();
    if (!await tx.settle(current, actualCost, spendEventKey, now)) {
      throw new Error('音訊任務已結算或取消');
    }
    const credited = await tx.refundReceipt?.(delta, `audio:${toUsdUnits(actualCost)}`);
    if (credited != null) return { spendEventKey, refundedUsd: credited };
    if (hasUnlimitedCredits(user.email)) return { spendEventKey, refundedUsd: 0 };

    const balance = resolveUserUsdBalance(user);
    const migrated = typeof user.creditUsd === 'number' && Number.isFinite(user.creditUsd);
    // Match refundCreditUsd: return spendable credit without replenishing bonus credit.
    const patch: Partial<AppUser> = {
      creditUsd: addUsd(balance.creditUsd, delta),
      updatedAt: now,
      ...(!migrated ? {
        bonusCreditUsd: balance.bonusCreditUsd,
        creditLimitUsd: balance.creditLimitUsd,
        creditMigratedAt: now,
      } : {}),
    };
    if (!await tx.refund(user, patch)) throw new Error('Wallet changed during audio settlement');
    return { spendEventKey, refundedUsd: delta };
  });
}

// Commit the reduced refundable charge and wallet delta together before reversing commission.
export async function settleCanvasAudioCharge(job: CanvasJob, cost: number): Promise<string> {
  const [client, jobs, users] = await Promise.all([
    getClientPromise(), canvasJobsCollection(), usersCollection(),
  ]);
  const result = await commitCanvasAudioSettlement(job, cost, work => client.withSession(session =>
    session.withTransaction(() => work({
      refundReceipt: (delta, key) => refundCanvasSpend(session, job.clerkUserId, `canvas:${job._id.toHexString()}`, delta, key),
      findJob: () => jobs.findOne({ _id: job._id, canvasId: job.canvasId, clerkUserId: job.clerkUserId }, { session }),
      findUser: () => users.findOne({ clerkUserId: job.clerkUserId }, { session }),
      settle: async (current, actualCost, spendEventKey, now) => {
        const update = await jobs.updateOne({
          _id: job._id, canvasId: job.canvasId, clerkUserId: job.clerkUserId,
          nodeId: job.nodeId, chargedUsd: current.chargedUsd,
          status: { $in: ['queued', 'running'] }, refundedAt: { $exists: false },
        }, { $set: { chargedUsd: actualCost, spendEventKey, updatedAt: now } }, { session });
        return update.modifiedCount === 1;
      },
      refund: async (user, patch) => {
        const update = await users.updateOne(walletConcurrencyFilter(user), { $set: patch }, { session });
        return update.modifiedCount === 1;
      },
    }), { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } }),
  ));
  if (result.refundedUsd > 0) {
    try {
      await reverseConsumeCommission(job.clerkUserId, result.refundedUsd, result.spendEventKey, {
        partialRefundEventKey: `audio:${job._id.toHexString()}:settle:${toUsdUnits(cost)}`,
      });
    } catch (error) {
      console.error('affiliate reverse commission failed', error);
    }
  }
  return result.spendEventKey;
}
