import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { usersCollection, affiliatesCollection, affiliateLedgerCollection, payoutRequestsCollection } from '@/dao';
import { affiliatePlansCollection, affiliateAdminAuditCollection } from '@/dao/affiliate-plans';
import { getClientPromise } from '@/dao/mongo';
import { affiliatePlanInputSchema, BASIC_AFFILIATE_PLAN } from '@/model/affiliate-plan';
import { resolveAffiliatePlan } from './plans';
import { isVerifiedPayoutHold } from './payouts';
import { ensureAffiliateProfile } from './engine';

export const affiliateObjectIdSchema = z.string().regex(/^[a-fA-F0-9]{24}$/);
export const affiliateAdminReadSchema = z.object({ query: z.string().trim().max(200).optional(), userId: affiliateObjectIdSchema.optional() }).strict();
export const affiliateUserInputSchema = z.object({ userId: affiliateObjectIdSchema, enabled: z.boolean(), planId: z.string().min(1).max(100) }).strict();
export const affiliatePayoutResolutionSchema = z.object({ id: affiliateObjectIdSchema, outcome: z.enum(['paid', 'rejected']), reference: z.string().trim().max(300), reason: z.string().trim().max(2000) }).strict().superRefine((input, ctx) => {
  if (input.outcome === 'paid' && !input.reference) ctx.addIssue({ code: 'custom', message: '已付款必須提供付款參考編號', path: ['reference'] });
  if (input.outcome === 'rejected' && !input.reason) ctx.addIssue({ code: 'custom', message: '拒絕必須提供原因', path: ['reason'] });
});

export async function getAffiliateAdminData(input: z.infer<typeof affiliateAdminReadSchema>) {
  const [users, wallets, ledger, payouts, plansCol] = await Promise.all([usersCollection(), affiliatesCollection(), affiliateLedgerCollection(), payoutRequestsCollection(), affiliatePlansCollection()]);
  const escaped = input.query?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const members = await users.find(escaped ? { $or: [{ email: { $regex: escaped, $options: 'i' } }, { name: { $regex: escaped, $options: 'i' } }] } : {}).sort({ createdAt: -1 }).limit(50).toArray();
  const profiles = await wallets.find({ clerkUserId: { $in: members.map(user => user.clerkUserId) } }).toArray();
  const byUser = new Map(profiles.map(profile => [profile.clerkUserId, profile]));
  const versions = await plansCol.find({}).sort({ version: -1 }).limit(5000).toArray();
  const latest = new Map<string, { id: string; name: string; version: number; ratesBps: [number, number, number] }>();
  latest.set('basic', { ...BASIC_AFFILIATE_PLAN });
  for (const plan of versions) if (!latest.has(plan.planId)) latest.set(plan.planId, { id: plan.planId, name: plan.name, version: plan.version, ratesBps: plan.ratesBps });
  const selectedUser = input.userId ? await users.findOne({ _id: new ObjectId(input.userId) }) : null;
  let selected;
  if (selectedUser) {
    const [entries, requests, wallet] = await Promise.all([
      ledger.find({ affiliateClerkUserId: selectedUser.clerkUserId }).sort({ createdAt: -1 }).limit(200).toArray(),
      payouts.find({ clerkUserId: selectedUser.clerkUserId }).sort({ createdAt: -1 }).limit(200).toArray(),
      wallets.findOne({ clerkUserId: selectedUser.clerkUserId }),
    ]);
    const holds = await ledger.find({ _id: { $in: requests.flatMap(p => p.holdLedgerId ? [p.holdLedgerId] : []) } }).toArray();
    const holdMap = new Map(holds.map(h => [h._id.toHexString(), h]));
    selected = { id: selectedUser._id.toHexString(), ledger: entries.map(e => ({ id: e._id.toHexString(), kind: e.kind, amountCents: e.amountCents, createdAt: e.createdAt.toISOString(), eventKey: e.eventKey })),
      payouts: requests.map(p => ({ id: p._id.toHexString(), amountCents: p.amountCents, status: p.status, createdAt: p.createdAt.toISOString(), holdVerified: isVerifiedPayoutHold(p, wallet, p.holdLedgerId ? holdMap.get(p.holdLedgerId.toHexString()) ?? null : null), paymentReference: p.paymentReference, resolutionReason: p.resolutionReason })),
    };
  }
  return { users: members.map(user => {
    const profile = byUser.get(user.clerkUserId);
    return { id: user._id.toHexString(), email: user.email, name: user.name, enabled: user.affiliateEnabled === true, planId: user.affiliatePlanId || 'basic', code: profile?.code, pendingCents: profile?.pendingCents ?? 0, paidCents: profile?.paidCents ?? 0, lifetimeEarnedCents: profile?.lifetimeEarnedCents ?? 0 };
  }), plans: [...latest.values()], ...(selected ? { selected } : {}) };
}

export async function saveAffiliateUser(input: z.infer<typeof affiliateUserInputSchema>, actorClerkUserId: string) {
  const [client, users, audit] = await Promise.all([getClientPromise(), usersCollection(), affiliateAdminAuditCollection()]);
  // Prepare a wallet before enabling earnings, even if the partner never opens their dashboard.
  await resolveAffiliatePlan(input.planId);
  if (input.enabled) {
    const user = await users.findOne({ _id: new ObjectId(input.userId) });
    if (!user) throw new Error('找不到使用者');
    await ensureAffiliateProfile(user);
  }
  await client.withSession(session => session.withTransaction(async () => {
    await resolveAffiliatePlan(input.planId, session);
    const before = await users.findOne({ _id: new ObjectId(input.userId) }, { session });
    if (!before) throw new Error('找不到使用者');
    const after = { affiliateEnabled: input.enabled, affiliatePlanId: input.planId, updatedAt: new Date() };
    await users.updateOne({ _id: before._id }, { $set: after }, { session });
    await audit.insertOne({ actorClerkUserId, action: 'user', targetId: input.userId, before: { affiliateEnabled: before.affiliateEnabled, affiliatePlanId: before.affiliatePlanId }, after, createdAt: new Date() }, { session });
  }));
}

export async function saveAffiliatePlan(input: z.infer<typeof affiliatePlanInputSchema>, actorClerkUserId: string) {
  const id = input.id || new ObjectId().toHexString();
  if (id === 'basic') throw new Error('Basic 為固定預設方案，請建立新方案');
  const [client, plans, audit] = await Promise.all([getClientPromise(), affiliatePlansCollection(), affiliateAdminAuditCollection()]);
  await client.withSession(session => session.withTransaction(async () => {
    const before = await plans.findOne({ planId: id }, { session, sort: { version: -1 } });
    if (input.id && !before) throw new Error('找不到方案');
    const version = (before?.version ?? 0) + 1;
    // Deterministic primary key prevents concurrent edits from creating duplicate versions.
    const after = { _id: `${id}:${version}`, planId: id, name: input.name, ratesBps: input.ratesBps, version, createdAt: new Date(), createdBy: actorClerkUserId };
    await plans.insertOne(after, { session });
    await audit.insertOne({ actorClerkUserId, action: 'plan', targetId: id, before, after, createdAt: new Date() }, { session });
  }));
}
