import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { MongoClient } from 'mongodb';
import type { UxEvent } from '@/model/ux-event';
import { canvasPaymentFunnel, paymentSummary } from './canvas-payment-funnel';

test('empty payment cohort has no fabricated average or responses', () => {
  const report = paymentSummary();
  assert.equal(report.averageShortfall, null);
  assert.equal(report.unresolved, 0);
  assert.equal(report.noAnswer, 0);
  assert.equal(report.reasons.skip, 0);
});

// Opt in with a disposable local mongod port; never use the application database.
const port = Number(process.env.TEST_PAYMENT_MONGO_PORT);
test('payment cohort deduplicates authenticated attempts and excludes verified payments from exit reasons', { skip: !port }, async () => {
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
  const client = new MongoClient(`mongodb://127.0.0.1:${port}/?directConnection=true`);
  const db = client.db(`test_payment_${randomUUID()}`);
  const events = db.collection<UxEvent>('ux_events');
  const now = new Date('2026-12-30T12:00:00Z');
  const attemptId = randomUUID();
  const view = 'canvas_topup_viewed';
  const answer = 'canvas_survey_answered';
  function row(event: string, user = 'a', params: UxEvent['params'] = {}): UxEvent {
    return { event, category: 'billing', source: 'server', clerkUserId: user, createdAt: now, params: { attemptId, ...params } };
  }
  try {
    await events.insertMany([
      row(view, 'a', { shortfallUsd: 2 }), row(view, 'a', { shortfallUsd: 80 }),
      row('canvas_checkout_clicked'), row('canvas_checkout_clicked'), row('canvas_checkout_cancelled'),
      row('canvas_survey_offered'), row(answer, 'a', { reason: 'later' }), row('canvas_checkout_paid'),
      row(view, 'b', { shortfallUsd: 4 }), row('canvas_credit_received', 'b'), row('canvas_checkout_opened', 'b'),
      row('canvas_checkout_clicked', 'c'),
      row('canvas_survey_offered', 'b'), row(answer, 'b', { reason: 'price' }), row(answer, 'b', { reason: 'price' }),
      row(view, 'c'), row('canvas_survey_offered', 'c'), row(answer, 'c', { reason: 'skip' }),
      row(view, 'd'), row('canvas_survey_offered', 'd'), row(answer, 'd', { reason: 'unknown' }),
      row(view, 'a', { attemptId: randomUUID() }), row('canvas_checkout_paid', 'orphan'),
      { ...row('canvas_checkout_paid', 'b'), source: 'client' }, { ...row(view, 'e'), source: 'client' },
      row(view, ''), row(view, 'bad', { attemptId: 'bogus' }),
      { ...row(view, 'old'), createdAt: new Date(now.getTime() - 30 * 86400000 - 1) },
      row('canvas_checkout_opened', 'old'), row('workflow_insufficient_credit'),
      { ...row('run_blocked_insufficient_credits'), source: 'client' },
    ]);
    const report = await canvasPaymentFunnel(now, events);
    assert.equal(report.stages.canvas_topup_viewed, 5);
    assert.equal(report.stages.canvas_checkout_clicked, 2);
    assert.equal(report.stages.canvas_checkout_opened, 1);
    assert.equal(report.stages.canvas_checkout_cancelled, 1);
    assert.equal(report.stages.canvas_checkout_paid, 1);
    assert.equal(report.stages.canvas_credit_received, 1);
    assert.equal(report.unresolved, 4);
    assert.equal(report.beforeCheckout, 2);
    assert.equal(report.afterClick, 1);
    assert.equal(report.afterOpen, 1);
    assert.equal(report.averageShortfall, 3);
    assert.equal(report.reasons.price, 1);
    assert.equal(report.reasons.later, 0);
    assert.equal(report.reasons.skip, 1);
    assert.equal(report.noAnswer, 1);
    assert.equal(report.workflowBlocked, 1);
    assert.equal(report.runBlocked, 1);
  } finally {
    await db.dropDatabase();
    await client.close();
  }
});
