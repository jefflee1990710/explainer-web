import { createHash } from 'node:crypto';
import type { ClientSession, Db } from 'mongodb';
import { trialDay } from './trial-eligibility';

export const WELCOME_CREDIT_USD = 1;

export type TrialGrant = {
  clerkUserId: string;
  emailHash: string;
  ipHash?: string;
  deviceHash?: string;
  createdAt: Date;
  hkDay: string;
  source?: 'welcome';
};

type TrialGuard = { _id: 'daily-hk20'; hkDay: string; count: number; updatedAt: Date; revision?: number };

export function trialHash(value: string, salt: string) {
  return createHash('sha256').update(`${salt}:${value}`).digest('hex');
}

// Both paths must write the same guard before checking historical grants. A real
// increment forces MongoDB to retry conflicting snapshots even in the same ms.
export async function lockTrialGrants(db: Db, session: ClientSession, now: Date) {
  const guards = db.collection<TrialGuard>('trial_trial_guards');
  const current = await guards.findOneAndUpdate({ _id: 'daily-hk20' }, {
    $inc: { revision: 1 }, $setOnInsert: { hkDay: trialDay(now), count: 0 }, $set: { updatedAt: now },
  }, { upsert: true, returnDocument: 'after', session });
  if (!current) throw new Error('Could not lock trial grants');
  return { guards, current, grants: db.collection<TrialGrant>('trial_grants') };
}
