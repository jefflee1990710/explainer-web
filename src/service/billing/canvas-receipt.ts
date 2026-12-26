import type { ClientSession } from 'mongodb';
import { getDb } from '@/dao/mongo';
import { usersCollection } from '@/dao';
import { addUsd, toUsdUnits, roundUsd4 } from './usd';

export type CanvasSpend = {
  _id: string; clerkUserId: string; chargedUsd: number; trialSpentUsd: number;
  paidSpentUsd: number; trialExpiresAt?: Date; createdAt: Date; refundedUsd: number;
  refundKeys?: string[];
  refunds?: { key: string; amount: number; paidUsd: number; trialUsd: number; at: Date }[];
};

// Reverse paid funds first so the retained charge still spends trial first.
export function allocateRefund(r: CanvasSpend, amount: number, key: string, expiry?: Date, now = new Date()) {
  if (r.refundKeys?.includes(key)) return null;
  const total = toUsdUnits(r.chargedUsd), paid = toUsdUnits(r.paidSpentUsd);
  const prior = toUsdUnits(r.refundedUsd), requested = toUsdUnits(amount);
  if (![r.chargedUsd,r.paidSpentUsd,r.trialSpentUsd,r.refundedUsd,amount].every(v => Number.isFinite(v) && v >= 0) ||
      paid + toUsdUnits(r.trialSpentUsd) !== total || prior + requested > total || requested <= 0) throw new Error('Invalid Canvas refund');
  const paidUsd = Math.min(requested, Math.max(0, paid - prior)) / 10000;
  const trialUsd = expiry instanceof Date && expiry > now && r.trialExpiresAt instanceof Date && expiry.getTime() === r.trialExpiresAt.getTime()
    ? roundUsd4(amount - paidUsd) : 0;
  return { paidUsd, trialUsd, refundedUsd: addUsd(r.refundedUsd, amount) };
}

// null identifies pre-receipt jobs. Job claim and refund event share this transaction.
export async function refundCanvasSpend(session: ClientSession, uid: string, id: string, amount: number, key: string) {
  if (!session.inTransaction()) throw new Error('Canvas refund requires transaction');
  const receipts = (await getDb()).collection<CanvasSpend>('canvas_spend_receipts');
  const r = await receipts.findOne({ _id: id }, { session });
  if (!r) return null;
  if (r.clerkUserId !== uid) throw new Error('Canvas payer mismatch');
  const users = await usersCollection();
  const user = await users.findOne({ clerkUserId: uid }, { session });
  if (!user) throw new Error('Canvas payer missing');
  const now = new Date();
  const split = allocateRefund(r, amount, key, user.trialExpiresAt, now);
  if (!split) return 0;
  const claim = await receipts.updateOne({ _id: id, refundedUsd: r.refundedUsd, refundKeys: { $ne: key } },
    { $set: { refundedUsd: split.refundedUsd }, $push: { refundKeys: key,
      refunds: { key, amount, paidUsd: split.paidUsd, trialUsd: split.trialUsd, at: now } } }, { session });
  if (!claim.modifiedCount) throw new Error('Canvas refund conflict');
  const credited = addUsd(split.paidUsd, split.trialUsd);
  if (credited) {
    const result = await users.updateOne({ clerkUserId: uid }, { $set: {
      creditUsd: addUsd(user.creditUsd ?? 0, split.paidUsd), updatedAt: now,
      ...(split.trialUsd ? { trialCreditUsd: addUsd(user.trialCreditUsd ?? 0, split.trialUsd) } : {}),
    } }, { session });
    if (!result.modifiedCount) throw new Error('Canvas wallet conflict');
  }
  return credited;
}
