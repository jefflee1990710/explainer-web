import { isEmailOrUidBlocked, normalizeEmail } from '@/dao/blocked-users';
import { getClientPromise, getDb } from '@/dao/mongo';
import { usersCollection } from '@/dao/users';
import type { AppUser } from '@/model/user';
import { persistUxEvent } from '@/service/analytics/ux-tracker';
import { adminAuth } from '@/service/firebase/admin';
import { applyPackPurchaseUsd, resolveUserUsdBalance } from './credit-balance';
import { trialDay } from './trial-eligibility';
import { lockTrialGrants, trialHash, WELCOME_CREDIT_USD } from './welcome-credits';

type VerifiedRecord = { uid: string; disabled: boolean; email?: string; emailVerified: boolean };

export async function hasTrialGrant(user: AppUser) {
  if (user.welcomeCreditGrantedAt) return true;
  if (user.welcomeCreditPending !== undefined) return false;
  // Legacy claims only wrote a grant receipt, without a welcome date on the user.
  const db = await getDb();
  return Boolean(await db.collection('trial_grants').findOne({ clerkUserId: user.clerkUserId }, { projection: { _id: 1 } }));
}

export async function grantWelcomeCredit(user: AppUser, freshRecord?: VerifiedRecord): Promise<AppUser> {
  if (!user.welcomeCreditPending || user.welcomeCreditGrantedAt || user.isBlocked) return user;
  const uid = user.clerkUserId;
  // Session cookies can predate verification or an email change. Only trust a live Admin record.
  const record = freshRecord ?? await adminAuth().getUser(uid);
  const email = normalizeEmail(record.email);
  if (record.uid !== uid || record.disabled) throw new Error('Account unavailable');
  if (!record.emailVerified || !email) return user;
  const blocked = await isEmailOrUidBlocked(email, uid);
  if (blocked.blocked) throw new Error(blocked.reason || 'Account unavailable');

  // Without the historical salt we cannot safely exclude prior manual claims.
  const salt = process.env.TRIAL_HASH_SALT;
  if (!salt) {
    console.error('Welcome credit pending: TRIAL_HASH_SALT is missing');
    return user;
  }
  const emailHash = trialHash(email, salt);
  const db = await getDb();
  const users = await usersCollection();
  const session = (await getClientPromise()).startSession();
  try {
    const result = await session.withTransaction(async () => {
      const now = new Date();
      const { grants } = await lockTrialGrants(db, session, now);
      const current = await users.findOne({ _id: user._id, clerkUserId: uid }, { session });
      if (!current || current.isBlocked) throw new Error('Account unavailable');
      if (!current.welcomeCreditPending || current.welcomeCreditGrantedAt) return { user: current, transitioned: false, granted: false };
      const duplicate = await grants.findOne({ $or: [{ clerkUserId: uid }, { emailHash }] }, { session });
      // A duplicate ends eligibility permanently, without reporting a grant on this account.
      const fields = {
        welcomeCreditPending: false, updatedAt: now,
        ...(!duplicate && {
          ...applyPackPurchaseUsd(resolveUserUsdBalance(current), WELCOME_CREDIT_USD),
          creditMigratedAt: current.creditMigratedAt ?? now, welcomeCreditGrantedAt: now,
        }),
      };
      const updated = await users.updateOne({ _id: current._id, welcomeCreditPending: true }, { $set: fields }, { session });
      if (updated.matchedCount !== 1) throw new Error('Welcome credit state changed');
      if (!duplicate) {
        await grants.insertOne({ clerkUserId: uid, emailHash, source: 'welcome', createdAt: now, hkDay: trialDay(now) }, { session });
      }
      return { user: { ...current, ...fields }, transitioned: true, granted: !duplicate };
    });
    // Only the committed pending → resolved transition owns these events, even on retries.
    if (result.transitioned) {
      await persistUxEvent({ event: 'email_verified', category: 'auth', source: 'server', clerkUserId: uid });
      if (result.granted) {
        await persistUxEvent({ event: 'trial_credit_granted', category: 'billing', source: 'server', clerkUserId: uid, params: { grantType: 'welcome' } });
      }
    }
    return result.user;
  } finally {
    await session.endSession();
  }
}
