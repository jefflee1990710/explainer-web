import { ObjectId, type ClientSession, type OptionalId } from 'mongodb';
import { affiliatesCollection, affiliateLedgerCollection, payoutRequestsCollection } from '@/dao';
import { getClientPromise } from '@/dao/mongo';
import { affiliateAdminAuditCollection } from '@/dao/affiliate-plans';
import type { AffiliateLedgerEntry, AffiliateProfile, PayoutRequest } from '@/model/affiliate';
import { PAYOUT_MIN_CENTS } from './rates';

// Metadata alone is not proof: settlement also verifies the wallet lock and original ledger hold.
export function isVerifiedPayoutHold(payout: OptionalId<PayoutRequest>, wallet: OptionalId<AffiliateProfile> | null, hold: OptionalId<AffiliateLedgerEntry> | null): boolean {
  return payout.holdVersion === 1 && Number.isSafeInteger(payout.amountCents) && payout.amountCents >= PAYOUT_MIN_CENTS
    && !!payout._id && !!payout.holdLedgerId && !!payout.holdEventKey
    && !!wallet?.activePayoutId?.equals(payout._id)
    && !!hold?._id?.equals(payout.holdLedgerId)
    && hold.eventKey === payout.holdEventKey && hold.kind === 'payout'
    && hold.affiliateClerkUserId === payout.clerkUserId && hold.sourceClerkUserId === payout.clerkUserId
    && hold.amountCents === -payout.amountCents && hold.baseAmountCents === payout.amountCents;
}

export async function createAffiliatePayout(clerkUserId: string) {
  const [client, wallets, payouts, ledger] = await Promise.all([
    getClientPromise(), affiliatesCollection(), payoutRequestsCollection(), affiliateLedgerCollection(),
  ]);
  const id = new ObjectId();
  const holdId = new ObjectId();
  const eventKey = `payout:${id.toHexString()}:hold`;
  await client.withSession(session => session.withTransaction(async () => {
    // The wallet is the serialization point for concurrent requests, even before a unique index exists.
    if (await payouts.findOne({ clerkUserId, status: 'pending' }, { session })) throw new Error('已有進行中的提領申請');
    const wallet = await wallets.findOne({ clerkUserId }, { session });
    if (!wallet || !Number.isSafeInteger(wallet.pendingCents) || wallet.pendingCents < PAYOUT_MIN_CENTS) throw new Error(`最低提領 $${PAYOUT_MIN_CENTS / 100}`);
    const amountCents = wallet.pendingCents;
    const now = new Date();
    const held = await wallets.updateOne({ _id: wallet._id, pendingCents: amountCents, activePayoutId: { $exists: false } }, {
      $inc: { pendingCents: -amountCents }, $set: { activePayoutId: id, updatedAt: now },
    }, { session });
    if (held.modifiedCount !== 1) throw new Error('餘額已變更或已有提領保留款，請重試');
    await ledger.insertOne({ _id: holdId, affiliateClerkUserId: clerkUserId, sourceClerkUserId: clerkUserId,
      tier: 1, kind: 'payout', amountCents: -amountCents, rate: 0, baseAmountCents: amountCents, eventKey, createdAt: now,
    }, { session });
    await payouts.insertOne({ _id: id, clerkUserId, amountCents, status: 'pending', createdAt: now, updatedAt: now,
      holdVersion: 1, holdLedgerId: holdId, holdEventKey: eventKey,
    }, { session });
  }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } }));
}

export async function settleAffiliatePayout(input: { id: string; outcome: 'paid' | 'rejected'; reference: string; reason: string }, actorClerkUserId: string) {
  const [client, wallets, payouts, ledger, audit] = await Promise.all([
    getClientPromise(), affiliatesCollection(), payoutRequestsCollection(), affiliateLedgerCollection(), affiliateAdminAuditCollection(),
  ]);
  await client.withSession(session => session.withTransaction(async () => {
    const payout = await payouts.findOne({ _id: new ObjectId(input.id) }, { session });
    if (!payout || payout.status !== 'pending') throw new Error('提領不存在或已結案');
    const wallet = await wallets.findOne({ clerkUserId: payout.clerkUserId }, { session });
    const hold = payout.holdLedgerId ? await ledger.findOne({ _id: payout.holdLedgerId }, { session }) : null;
    if (!isVerifiedPayoutHold(payout, wallet, hold)) throw new Error('保留款未驗證，必須先人工對帳（reconciliation required）');
    const now = new Date();
    const resolution = { status: input.outcome, paymentReference: input.reference, resolutionReason: input.reason,
      resolvedBy: actorClerkUserId, resolvedAt: now, updatedAt: now, ...(input.outcome === 'paid' ? { paidAt: now } : {}),
    };
    const transitioned = await payouts.updateOne({ _id: payout._id, status: 'pending', holdVersion: 1, holdLedgerId: payout.holdLedgerId }, { $set: resolution }, { session });
    if (transitioned.modifiedCount !== 1) throw new Error('提領已由其他管理員處理');
    await applyPayoutWalletResolution(payout, input.outcome, session, now);
    await audit.insertOne({ actorClerkUserId, action: 'payout', targetId: input.id, before: payout, after: resolution, createdAt: now }, { session });
  }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } }));
}

async function applyPayoutWalletResolution(payout: OptionalId<PayoutRequest>, outcome: 'paid' | 'rejected', session: ClientSession, now: Date) {
  const wallets = await affiliatesCollection();
  const changed = await wallets.updateOne({ clerkUserId: payout.clerkUserId, activePayoutId: payout._id }, {
    $inc: outcome === 'paid' ? { paidCents: payout.amountCents } : { pendingCents: payout.amountCents },
    $unset: { activePayoutId: '' }, $set: { updatedAt: now },
  }, { session });
  if (changed.modifiedCount !== 1) throw new Error('保留款錢包已變更');
  if (outcome === 'rejected') await (await affiliateLedgerCollection()).insertOne({
    affiliateClerkUserId: payout.clerkUserId, sourceClerkUserId: payout.clerkUserId, tier: 1,
    kind: 'payout_release', amountCents: payout.amountCents, rate: 0, baseAmountCents: payout.amountCents,
    eventKey: `payout:${payout._id!.toHexString()}:release`, reversesEventKey: payout.holdEventKey, createdAt: now,
  }, { session });
}
