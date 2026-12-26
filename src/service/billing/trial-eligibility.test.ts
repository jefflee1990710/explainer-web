import test from 'node:test';
import assert from 'node:assert/strict';
import { trialDay, trialClaimFilter } from './trial-eligibility';

test('HK quota rolls at midnight; only IP and device restrictions roll after 24 hours', () => {
  const midnight = new Date('2026-12-26T16:00:00Z');
  assert.equal(trialDay(new Date(+midnight - 1)), '2026-12-26');
  assert.equal(trialDay(midnight), '2026-12-27');
  const createdAt = { $gt: new Date('2026-12-25T16:00:00Z') };
  assert.deepEqual(trialClaimFilter('a','b','c','d',midnight).$or, [
    { clerkUserId: 'a' }, { emailHash: 'b' }, { ipHash: 'c', createdAt }, { deviceHash: 'd', createdAt },
  ]);
});
