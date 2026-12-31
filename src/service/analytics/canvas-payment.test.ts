import assert from 'node:assert/strict';
import test from 'node:test';
import type { UxEvent } from '@/model/ux-event';
import { recordPaymentStep, answerSurvey, quoteAmounts } from './canvas-payment';

const input = { attemptId: '7e42470c-3491-4404-8954-94bbac0616e9', requiredUsd: 1.001, availableUsd: 0.964 };
function store() {
  const rows = new Map<string, UxEvent>();
  const collection = async () => ({
    updateOne(filter: UxEvent, update: { $setOnInsert: UxEvent }) {
      const key = String(filter._id);
      if (rows.has(key)) return { upsertedCount: 0 };
      rows.set(key, update.$setOnInsert);
      return { upsertedCount: 1 };
    },
    findOne(filter: Record<string, unknown>) {
      return [...rows.values()].find(row => row.event === filter.event && row.clerkUserId === filter.clerkUserId && row.params?.attemptId === filter['params.attemptId']);
    },
  });
  return { rows, collection: collection as unknown as typeof import('@/dao/ux-events').uxEventsCollection };
}

test('wallet shortfall preserves fractional cents and missing values', () => {
  assert.deepEqual(quoteAmounts(1.001, 0.964), { requiredUsd: 1.001, availableUsd: 0.964, shortfallUsd: 0.037 });
  assert.deepEqual(quoteAmounts(1.001), { requiredUsd: 1.001 });
});

test('one survey across tabs, only the offered account and attempt may answer once', async () => {
  const { rows, collection } = store();
  const dismiss = () => recordPaymentStep('uid', 'canvas_topup_dismissed', input, collection);
  assert.deepEqual(await Promise.all([dismiss(), dismiss()]), [true, false]);
  assert.equal(await recordPaymentStep('uid', 'canvas_topup_dismissed', { ...input, attemptId: crypto.randomUUID() }, collection), false);
  assert.equal(await answerSurvey('other', input.attemptId, 'price', collection), false);
  assert.equal(await answerSurvey('uid', crypto.randomUUID(), 'price', collection), false);
  assert.equal(await answerSurvey('uid', input.attemptId, 'private text', collection), false);
  assert.equal(await answerSurvey('uid', input.attemptId, 'skip', collection), true);
  assert.equal(await answerSurvey('uid', input.attemptId, 'price', collection), false);
  assert.equal([...rows.values()].find(row => row.event === 'canvas_survey_answered')?.params?.reason, 'skip');
});

test('reject forged payment and invalid amounts; do not store extra fields', async () => {
  const { rows, collection } = store();
  assert.equal(await recordPaymentStep('u', 'canvas_checkout_paid', input, collection), false);
  assert.equal(await recordPaymentStep('u', 'canvas_topup_viewed', { ...input, requiredUsd: Infinity }, collection), false);
  assert.equal(rows.size, 0);
  await recordPaymentStep('u', 'canvas_topup_viewed', { ...input, prompt: 'secret' }, collection);
  assert.deepEqual([...rows.values()][0].params, { ...input, shortfallUsd: 0.037 });
});
