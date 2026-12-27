import type { ClientSession, Collection, Filter, OptionalId } from 'mongodb';
import { getClientPromise } from '@/dao/mongo';
import { usersCollection } from '@/dao/users';
import type { AppUser } from '@/model/user';
import { applyPackPurchaseUsd, resolveUserUsdBalance } from '@/service/billing/credit-balance';
import { isAllowedCanvasMediaUrl } from '@/service/canvas/execution/media-url-guard';
import { entries, type Entry } from './entries';
import { publicPost } from './rules';

// Submission enforces the deadline. Operators may review the saved snapshot later.
const pending: Filter<Entry> = {
  jobId: { $exists: true }, approved: { $ne: true }, participationBonusAt: { $exists: false },
};

export function reviewPost(entry: Entry) {
  const post = typeof entry.url === 'string' && publicPost(entry.url);
  return post && post.postId === entry.postId && isAllowedCanvasMediaUrl(entry.videoUrl) &&
    entry.chargedUsd > 0 && entry.chargedUsd <= 1 && entry.runUsd >= Math.round(entry.chargedUsd * 10000) / 10000 && entry.runUsd <= 1 ? post.url : null;
}

export async function pendingEntries(page: number) {
  const rows = await (await entries()).find(pending).sort({ createdAt: 1, _id: 1 })
    .skip((page - 1) * 20).limit(21).toArray();
  return { rows: rows.slice(0, 20), more: rows.length > 20 };
}

export async function approveEntry(uid: string, adminId: string) {
  const [client, collection, users] = await Promise.all([getClientPromise(), entries(), usersCollection()]);
  return client.withSession(session => approveInTransaction(session, collection, users, uid, adminId));
}

export function approveInTransaction(session: ClientSession, collection: Collection<Entry>,
  users: Collection<OptionalId<AppUser>>, uid: string, adminId: string) {
  return session.withTransaction(async () => {
    // The account is the unique entry key. Re-read both records on every driver retry.
    const filter = { _id: uid, ...pending };
    const entry = await collection.findOne(filter, { session });
    if (!entry) return 'not-pending' as const;
    if (!reviewPost(entry)) return 'invalid' as const;
    const user = await users.findOne({ clerkUserId: uid }, { session });
    if (!user || user.isBlocked) return 'unavailable' as const;

    const now = new Date();
    const marked = await collection.updateOne(filter, { $set: {
      approved: true, approvedAt: now, approvedBy: adminId, participationBonusAt: now,
    } }, { session });
    if (marked.matchedCount !== 1) return 'not-pending' as const;
    // Only change the permanent wallet; no checkout, cash revenue or referral event.
    const balance = applyPackPurchaseUsd(resolveUserUsdBalance(user), 1);
    const credited = await users.updateOne({ _id: user._id, clerkUserId: uid, isBlocked: { $ne: true } }, {
      $set: { ...balance, creditMigratedAt: user.creditMigratedAt ?? now, updatedAt: now },
    }, { session });
    if (credited.matchedCount !== 1) throw new Error('Challenge credit failed; abort approval');
    return 'approved' as const;
  });
}
