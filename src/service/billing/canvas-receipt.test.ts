import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateRefund } from './canvas-receipt';

const now = new Date(1), expiry = new Date(2);
const receipt = { _id: 'canvas:test', clerkUserId: 'u', chargedUsd: 1, trialSpentUsd: .6,
  paidSpentUsd: .4, trialExpiresAt: expiry, createdAt: now, refundedUsd: 0 };

test('mixed partial keeps trial-first charge and caps subsequent full refund', () => {
  assert.deepEqual(allocateRefund(receipt,.7,'audio',expiry,now), { paidUsd:.4, trialUsd:.3, refundedUsd:.7 });
  const partial = { ...receipt, refundedUsd:.7 };
  assert.deepEqual(allocateRefund(partial,.3,'full',expiry,now), { paidUsd:0, trialUsd:.3, refundedUsd:1 });
  assert.throws(() => allocateRefund(partial,.3001,'full',expiry,now));
});
test('expired or replaced trial is consumed without conversion to paid funds', () => {
  for (const date of [expiry,new Date(3)]) assert.deepEqual(allocateRefund(receipt,1,'full',date,expiry),
    { paidUsd:.4, trialUsd:0, refundedUsd:1 });
});
test('partial replay cannot consume the remaining charge', () => {
  assert.equal(allocateRefund({ ...receipt, refundedUsd:.2, refundKeys:['audio'] },.2,'audio',expiry,now),null);
});
