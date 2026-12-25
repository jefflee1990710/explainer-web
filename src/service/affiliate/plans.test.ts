import assert from 'node:assert/strict';
import test from 'node:test';
import { affiliatePlanInputSchema, BASIC_AFFILIATE_PLAN, AFFILIATE_PLAN_MAX_RATES_BPS } from '@/model/affiliate-plan';

test('Basic preserves existing rates and every plan obeys each original tier cap', () => {
  assert.deepEqual(BASIC_AFFILIATE_PLAN.ratesBps, [400, 75, 25]);
  assert.deepEqual(AFFILIATE_PLAN_MAX_RATES_BPS, [1000, 200, 100]);
  assert.equal(affiliatePlanInputSchema.safeParse({ name: 'Custom', ratesBps: [1000, 200, 100] }).success, true);
  for (const ratesBps of [[1001, 0, 0], [0, 201, 0], [0, 0, 101], [-1, 0, 0], [1.5, 0, 0], [400, 75], [400, 75, 25, 0]]) {
    assert.equal(affiliatePlanInputSchema.safeParse({ name: 'Custom', ratesBps }).success, false);
  }
  assert.equal(affiliatePlanInputSchema.safeParse({ name: ' ', ratesBps: [0, 0, 0] }).success, false);
});
