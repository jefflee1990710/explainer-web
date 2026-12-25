import type { ObjectId, OptionalId } from "mongodb";
import { getClientPromise, getDb } from "@/dao/mongo";
import {
  affiliateLedgerCollection,
  affiliatesCollection,
  creditLotsCollection,
  usersCollection,
} from "@/dao";
import { generateAffiliateCode, normalizeAffiliateCode } from "@/service/affiliate/code";
import {
  cashCentsPerUsd,
  planFifoSpendUsd,
  resolveLotUsdRemaining,
  type FifoLotInput,
  type LotSpendSliceUsd,
  type NewLotInput,
} from "@/service/affiliate/lots";
import { AFFILIATE_ENABLED, isAffiliateAccount } from "@/service/affiliate/enabled";
import {
  BUY_RATES,
  CONSUME_RATES,
  commissionCents,
} from "@/service/affiliate/rates";
import {
  fromUsdUnits,
  legacyCreditsToUsd,
  roundUsd4,
  subUsd,
  toUsdUnits,
} from "@/service/billing/usd";
import type {
  AffiliateLedgerEntry,
  AffiliateProfile,
  AffiliateTier,
  CreditLot,
} from "@/model/affiliate";
import type { AppUser } from "@/model/user";
import { resolveAffiliatePlan } from './plans';

const MAX_FIFO_LOT_RETRIES = 5;

// Executes FIFO lot deductions with optimistic-lock contention retries, returning strictly the committed USD and cash base.
export async function executeFifoLotDeductions<TLot extends FifoLotInput>(input: {
  spendUsd: number;
  loadLots: () => Promise<TLot[]>;
  applySlice: (lot: TLot, slice: LotSpendSliceUsd, nextRemaining: number) => Promise<boolean>;
  maxRetries?: number;
}): Promise<{ allocatedUsd: number; allocatedAmountCents: number }> {
  const maxRetries = input.maxRetries ?? MAX_FIFO_LOT_RETRIES;
  let remainingUnits = Math.max(0, toUsdUnits(input.spendUsd));
  let allocatedUnits = 0;
  let allocatedAmountCents = 0;

  for (let attempt = 0; attempt <= maxRetries && remainingUnits > 0; attempt++) {
    const lots = await input.loadLots();
    const plan = planFifoSpendUsd(lots, fromUsdUnits(remainingUnits));
    if (plan.slices.length === 0) break;

    const lotsById = new Map(lots.map((l) => [l._id.toHexString(), l]));
    let contended = false;

    for (const slice of plan.slices) {
      const lot = lotsById.get(slice.lotId);
      if (!lot) continue;
      const nextRemaining = Math.max(0, subUsd(resolveLotUsdRemaining(lot), slice.creditUsd));
      const committed = await input.applySlice(lot, slice, nextRemaining);
      if (committed) {
        const sliceUnits = toUsdUnits(slice.creditUsd);
        remainingUnits = Math.max(0, remainingUnits - sliceUnits);
        allocatedUnits += sliceUnits;
        allocatedAmountCents += slice.amountCents;
      } else {
        // Re-read remaining lots and re-plan for the unallocated balance on optimistic-lock miss.
        contended = true;
        break;
      }
    }

    if (!contended) break;
  }

  return {
    allocatedUsd: fromUsdUnits(allocatedUnits),
    allocatedAmountCents,
  };
}

export async function ensureAffiliateProfile(
  user: Pick<AppUser, "_id" | "clerkUserId">,
): Promise<AffiliateProfile> {
  const affiliates = await affiliatesCollection();
  const existing = await affiliates.findOne({ clerkUserId: user.clerkUserId });
  if (existing) return existing;

  // Unique indexes (idempotent).
  await affiliates.createIndex({ clerkUserId: 1 }, { unique: true }).catch(() => {});
  await affiliates.createIndex({ code: 1 }, { unique: true }).catch(() => {});

  const now = new Date();
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateAffiliateCode();
    try {
      const doc: OptionalId<AffiliateProfile> = {
        clerkUserId: user.clerkUserId,
        userId: user._id,
        code,
        pendingCents: 0,
        paidCents: 0,
        lifetimeEarnedCents: 0,
        createdAt: now,
        updatedAt: now,
      };
      const insert = await affiliates.insertOne(doc);
      return { ...doc, _id: insert.insertedId } as AffiliateProfile;
    } catch {
      // Unique code collision — retry.
    }
  }
  throw new Error("無法建立推薦碼");
}

export async function findAffiliateByCode(code: string) {
  const normalized = normalizeAffiliateCode(code);
  if (!normalized) return null;
  const affiliates = await affiliatesCollection();
  return affiliates.findOne({ code: normalized });
}

// Build upline chain for a new signup: [L1 direct, L2, L3].
export function buildUplineIds(
  referrer: Pick<AppUser, "_id" | "uplineUserIds">,
): ObjectId[] {
  const chain: ObjectId[] = [referrer._id];
  for (const id of referrer.uplineUserIds || []) {
    if (chain.length >= 3) break;
    chain.push(id);
  }
  return chain;
}

export async function bindReferralOnSignup(
  newUser: AppUser,
  referralCode: string | undefined | null,
): Promise<AppUser> {
  if (!AFFILIATE_ENABLED) return newUser;
  if (newUser.referredByUserId) return newUser;
  if (!referralCode) return newUser;

  const affiliate = await findAffiliateByCode(referralCode);
  if (!affiliate) return newUser;
  if (affiliate.clerkUserId === newUser.clerkUserId) return newUser;

  const users = await usersCollection();
  const referrer = await users.findOne({ clerkUserId: affiliate.clerkUserId });
  if (!referrer || !isAffiliateAccount(referrer)) return newUser;

  // Block cycles: refuse if new user id already appears in referrer's upline.
  const upline = buildUplineIds(referrer);
  if (upline.some((id) => id.equals(newUser._id))) return newUser;

  await users.updateOne(
    { _id: newUser._id, referredByUserId: { $exists: false } },
    {
      $set: {
        referredByUserId: referrer._id,
        uplineUserIds: upline,
        updatedAt: new Date(),
      },
    },
  );

  return {
    ...newUser,
    referredByUserId: referrer._id,
    uplineUserIds: upline,
  };
}

// FIFO receipts keep refunds independent of the affiliate earnings ledger.
type FifoReceipt = {
  _id: string;
  clerkUserId: string;
  allocatedUsd: number;
  allocatedAmountCents: number;
  refundedUnits: number;
  refundedCents: number;
};

async function fifoReceipts() {
  return (await getDb()).collection<FifoReceipt>("affiliate_fifo_receipts");
}

async function uplineClerkIds(source: AppUser): Promise<
  { tier: AffiliateTier; clerkUserId: string; planId?: string }[]
> {
  const uplineIds = source.uplineUserIds || [];
  if (uplineIds.length === 0) return [];
  const users = await usersCollection();
  const uplineUsers = await users
    .find({ _id: { $in: uplineIds } })
    .toArray();
  const byId = new Map(uplineUsers.map((u) => [u._id.toHexString(), u]));
  const result: { tier: AffiliateTier; clerkUserId: string; planId?: string }[] = [];
  for (let i = 0; i < Math.min(uplineIds.length, 3); i++) {
    const id = uplineIds[i]!;
    const user = byId.get(id.toHexString());
    if (!user || !isAffiliateAccount(user)) continue;
    if (user.clerkUserId === source.clerkUserId) continue;
    result.push({ tier: (i + 1) as AffiliateTier, clerkUserId: user.clerkUserId, planId: user.affiliatePlanId });
  }
  return result;
}

// Record purchase commission + create FIFO USD credit lot.
export async function recordPurchaseCommission(input: {
  buyerClerkUserId: string;
  amountPaidCents: number;
  creditUsd: number;
  lot: NewLotInput;
  eventKey: string;
}) {
  if (!AFFILIATE_ENABLED) return;
  const users = await usersCollection();
  const buyer = await users.findOne({ clerkUserId: input.buyerClerkUserId });
  if (!buyer) return;

  const creditUsd = Math.max(0, roundUsd4(input.creditUsd));
  const ratePerUsd = cashCentsPerUsd(input.amountPaidCents, creditUsd);

  const [client, lots, ledger, affiliates] = await Promise.all([
    getClientPromise(), creditLotsCollection(), affiliateLedgerCollection(), affiliatesCollection(),
  ]);
  await lots.createIndex({ sourceId: 1 }, { unique: true });
  await lots.createIndex({ clerkUserId: 1, createdAt: 1 });
  await ledger.createIndex({ eventKey: 1 }, { unique: true });
  const uplines = input.amountPaidCents > 0 ? await uplineClerkIds(buyer) : [];
  // A committed lot marks the whole purchase, including any tier credits, as processed.
  await client.withSession(session => session.withTransaction(async () => {
    const createdAt = new Date();
    if (toUsdUnits(creditUsd) > 0) {
      const result = await lots.updateOne({ sourceId: input.lot.sourceId }, { $setOnInsert: {
        clerkUserId: input.buyerClerkUserId, source: input.lot.source, sourceId: input.lot.sourceId,
        creditUsdRemaining: creditUsd, creditUsdOriginal: creditUsd, cashCentsPerUsd: ratePerUsd,
        amountPaidCents: input.amountPaidCents, createdAt,
      } }, { session, upsert: true });
      if (!result.upsertedCount) return;
    }
    for (const { tier, clerkUserId, planId } of uplines) {
      // Use each recipient's plan at their original tier, never compact disabled uplines.
      const plan = await resolveAffiliatePlan(planId, session);
      const rateBps = plan.ratesBps[tier - 1]!;
      const rate = rateBps / 10000;
      const amountCents = commissionCents(input.amountPaidCents, rate);
      if (amountCents <= 0) continue;
      const eventKey = `${input.eventKey}:buy:L${tier}`;
      const result = await ledger.updateOne({ eventKey }, { $setOnInsert: {
        affiliateClerkUserId: clerkUserId, sourceClerkUserId: input.buyerClerkUserId,
        tier, kind: "buy", amountCents, rate, rateBps, planId: plan.id, planVersion: plan.version,
        baseAmountCents: input.amountPaidCents,
        creditUsd, cashCentsPerUsd: ratePerUsd, eventKey, createdAt,
      } }, { session, upsert: true });
      if (!result.upsertedCount) continue;
      const credited = await affiliates.updateOne({ clerkUserId }, {
        $inc: { pendingCents: amountCents, lifetimeEarnedCents: amountCents },
        $set: { updatedAt: createdAt },
      }, { session });
      if (!credited.matchedCount) throw new Error("Missing affiliate wallet");
    }
  }));
}

// Retain the billing hook for FIFO only. Spending never creates affiliate earnings.
export async function recordConsumeCommission(
  spenderClerkUserId: string,
  creditUsd: number,
  eventKey: string,
) {
  if (!AFFILIATE_ENABLED) return;
  const spend = Math.max(0, roundUsd4(creditUsd));
  if (toUsdUnits(spend) <= 0) return;

  const [client, receipts, lotsCol] = await Promise.all([
    getClientPromise(), fifoReceipts(), creditLotsCollection(),
  ]);
  await client.withSession(session => session.withTransaction(async () => {
    if (await receipts.findOne({ _id: eventKey }, { session })) return;
    const allocation = await executeFifoLotDeductions({
      spendUsd: spend,
      loadLots: () => lotsCol.find({
        clerkUserId: spenderClerkUserId,
        $or: [
          { creditUsdRemaining: { $gt: 0 } },
          { creditUsdRemaining: { $exists: false }, creditsRemaining: { $gt: 0 } },
        ],
      }, { session }).sort({ createdAt: 1, _id: 1 }).toArray(),
      applySlice: async (lot, slice, nextRemaining) => {
        // The transaction protects this snapshot from concurrent writers.
        const result = await lotsCol.updateOne({ _id: lot._id }, {
          $set: {
            creditUsdRemaining: nextRemaining,
            ...(slice.isLegacy ? {
              creditUsdOriginal: legacyCreditsToUsd(lot.creditsOriginal ?? lot.creditsRemaining ?? 0),
              cashCentsPerUsd: slice.cashCentsPerUsd,
            } : {}),
          },
        }, { session });
        return result.modifiedCount === 1;
      },
    });
    await receipts.insertOne({
      _id: eventKey, clerkUserId: spenderClerkUserId, ...allocation, refundedUnits: 0, refundedCents: 0,
    }, { session });
  }));
}

// Reverse consume commissions for a failed generation refund and restore a FIFO USD lot.
export async function reverseConsumeCommission(
  spenderClerkUserId: string,
  creditUsd: number,
  originalEventKey?: string,
  options?: { partialRefundEventKey: string },
) {
  if (!AFFILIATE_ENABLED) return;
  if (options && !originalEventKey) throw new Error("Partial refunds require the original spend key");
  const refunded = Math.max(0, roundUsd4(creditUsd));
  if (toUsdUnits(refunded) <= 0) return;

  if (originalEventKey) {
    const [client, receipts, lots] = await Promise.all([
      getClientPromise(), fifoReceipts(), creditLotsCollection(),
    ]);
    const restored = await client.withSession(session => session.withTransaction(async () => {
      const receipt = await receipts.findOne({ _id: originalEventKey, clerkUserId: spenderClerkUserId }, { session });
      if (!receipt) return false;
      const total = toUsdUnits(receipt.allocatedUsd);
      const refundedUnits = Math.min(total, receipt.refundedUnits + toUsdUnits(refunded));
      if (refundedUnits <= receipt.refundedUnits) return true;
      const refundedCents = Math.round(receipt.allocatedAmountCents * refundedUnits / total);
      const usd = fromUsdUnits(refundedUnits - receipt.refundedUnits);
      const base = refundedCents - receipt.refundedCents;
      const sourceId = options ? `refund:${originalEventKey}:partial:${options.partialRefundEventKey}` : `refund:${originalEventKey}`;
      if (await lots.findOne({ sourceId }, { session })) return true;
      await receipts.updateOne({ _id: originalEventKey }, { $set: { refundedUnits, refundedCents } }, { session });
      await lots.insertOne({
        clerkUserId: spenderClerkUserId, source: "bonus", sourceId, creditUsdRemaining: usd,
        creditUsdOriginal: usd, cashCentsPerUsd: cashCentsPerUsd(base, usd), amountPaidCents: base, createdAt: new Date(),
      }, { session });
      return true;
    }));
    if (restored) return;
  }

  const ledger = await affiliateLedgerCollection();
  let originals =
    originalEventKey
      ? await ledger
          .find({
            sourceClerkUserId: spenderClerkUserId,
            kind: "consume",
            eventKey: {
              $regex: `^${escapeRegex(originalEventKey)}:consume:L`,
            },
          })
          .toArray()
      : [];

  // Async refunds (webhook) may lack the spend key — reverse a matching recent consume by USD amount.
  if (!originalEventKey && !options) {
    const recent = await ledger
      .find({
        sourceClerkUserId: spenderClerkUserId,
        kind: "consume",
        creditUsd: refunded,
      })
      .sort({ createdAt: -1 })
      .limit(3)
      .toArray();
    const grouped = new Map<string, typeof recent>();
    for (const entry of recent) {
      const prefix = entry.eventKey.replace(/:consume:L\d+$/, "");
      const list = grouped.get(prefix) || [];
      list.push(entry);
      grouped.set(prefix, list);
    }
    const firstGroup = grouped.values().next().value;
    if (firstGroup) originals = firstGroup;
  }

  if (originals.length === 0) return;
  const [client, lots, affiliates] = await Promise.all([
    getClientPromise(), creditLotsCollection(), affiliatesCollection(),
  ]);
  await ledger.createIndex({ eventKey: 1 }, { unique: true });
  await lots.createIndex({ sourceId: 1 }, { unique: true });
  // Keep reversal, affiliate balance and refund lot atomic; conflicting refunds retry from a fresh snapshot.
  await client.withSession(session => session.withTransaction(() => executeConsumeCommissionReversal({
    originals, refundedUsd: refunded, spenderClerkUserId, originalEventKey,
    partialRefundEventKey: options?.partialRefundEventKey,
  }, {
    findReversals: original => ledger.find({
      kind: "consume_reverse", reversesEventKey: original.eventKey,
    }, { session }).toArray(),
    writeLedger: async entry => {
      await ledger.insertOne({ ...entry, createdAt: new Date() }, { session });
      return true;
    },
    creditAffiliate: async (clerkUserId, amountCents) => {
      await affiliates.updateOne({ clerkUserId }, {
        $inc: { pendingCents: amountCents }, $set: { updatedAt: new Date() },
      }, { session });
    },
    restoreLot: async lot => {
      await lots.insertOne(lot, { session });
    },
  }), { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } }));
}

type ReversalEntry = Omit<AffiliateLedgerEntry, "_id" | "createdAt">;
type ReversalDependencies = {
  findReversals(original: OptionalId<AffiliateLedgerEntry>): Promise<OptionalId<AffiliateLedgerEntry>[]>;
  writeLedger(entry: ReversalEntry): Promise<boolean>;
  creditAffiliate(clerkUserId: string, amountCents: number): Promise<void>;
  restoreLot(lot: Omit<CreditLot, "_id">): Promise<void>;
};

// Use cumulative targets so partial refunds plus the final remainder exactly conserve cents.
export async function executeConsumeCommissionReversal(input: {
  originals: OptionalId<AffiliateLedgerEntry>[];
  refundedUsd: number;
  spenderClerkUserId: string;
  originalEventKey?: string;
  partialRefundEventKey?: string;
}, deps: ReversalDependencies) {
  const refundedUnits = Math.max(0, toUsdUnits(input.refundedUsd));
  if (refundedUnits === 0) return;
  let restored: { base: number; usd: number } | undefined;
  for (const original of input.originals) {
    const reverseKey = input.partialRefundEventKey
      ? `${original.eventKey}:partial:${input.partialRefundEventKey}`
      : `${original.eventKey}:reverse`;
    const prior = await deps.findReversals(original);
    const existing = prior.find(entry => entry.eventKey === reverseKey);
    if (existing) continue;
    const originalUnits = toUsdUnits(original.creditUsd ?? input.refundedUsd);
    const previousUnits = prior.reduce((sum, entry) => sum + toUsdUnits(entry.creditUsd ?? 0), 0);
    const nextUnits = Math.min(originalUnits, previousUnits + refundedUnits);
    if (nextUnits <= previousUnits || originalUnits <= 0) continue;
    const previousBase = prior.reduce((sum, entry) => sum + entry.baseAmountCents, 0);
    const previousCommission = -prior.reduce((sum, entry) => sum + entry.amountCents, 0);
    const fullyRefunded = nextUnits === originalUnits;
    const targetBase = fullyRefunded ? original.baseAmountCents
      : Math.round(original.baseAmountCents * nextUnits / originalUnits);
    const targetCommission = fullyRefunded ? original.amountCents
      : Math.floor(original.amountCents * nextUnits / originalUnits);
    const base = Math.max(0, targetBase - previousBase);
    const reversedCents = Math.max(0, targetCommission - previousCommission);
    const usd = fromUsdUnits(nextUnits - previousUnits);
    const amountCents = reversedCents === 0 ? 0 : -reversedCents;
    const inserted = await deps.writeLedger({
      affiliateClerkUserId: original.affiliateClerkUserId,
      sourceClerkUserId: input.spenderClerkUserId,
      tier: original.tier, kind: "consume_reverse", amountCents,
      rate: original.rate, baseAmountCents: base, creditUsd: usd,
      cashCentsPerUsd: cashCentsPerUsd(base, usd),
      eventKey: reverseKey, reversesEventKey: original.eventKey,
    });
    if (inserted) {
      await deps.creditAffiliate(original.affiliateClerkUserId, amountCents);
      restored ??= { base, usd };
    }
  }
  if (!restored) return;
  const sourceId = input.partialRefundEventKey
    ? `refund:${input.originalEventKey}:partial:${input.partialRefundEventKey}`
    : `refund:${input.originalEventKey || input.originals[0]!.eventKey}`;
  await deps.restoreLot({
    clerkUserId: input.spenderClerkUserId, source: "bonus", sourceId,
    creditUsdRemaining: restored.usd, creditUsdOriginal: restored.usd,
    cashCentsPerUsd: cashCentsPerUsd(restored.base, restored.usd),
    amountPaidCents: restored.base, createdAt: new Date(),
  });
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export { BUY_RATES, CONSUME_RATES };
