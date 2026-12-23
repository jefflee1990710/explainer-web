import test from 'node:test';
import assert from 'node:assert/strict';
import { canvasDisplayStatus, canvasIssue, describeCanvasIssue } from './execution-issue';
import { UPSTREAM_FAILED_ERROR } from './orphan-busy';

test('provider text never becomes copy or trace, including on a second formatting pass', () => {
  const issue = canvasIssue({lastJobId:'private-token', lastError:'429 https://private/key?token=SECRET /tmp/path'});
  assert.equal(issue.retryable, true);
  assert.equal(issue.billing, 'unknown');
  assert.deepEqual(canvasIssue({ lastError: issue.code }), issue);
  for (const zh of [true, false]) {
    const message = describeCanvasIssue(issue, zh);
    assert.match(message, zh ? /稍後重試/ : /Try again later/);
    assert.doesNotMatch(message, /SECRET|private|tmp/);
  }
});

test('uncertain dispatch overrides transient diagnostics; charges are not settlements', () => {
  const data = { lastJobId:'abcdef012345678901234567', lastError: 'timeout', lastCostUsd: 0.12 };
  const issue = canvasIssue({ ...data, dispatchPhase:'uncertain' });
  assert.equal(issue.retryable, false);
  assert.equal(issue.billing, 'refund_unconfirmed');
  assert.equal(issue.trace, data.lastJobId);
  assert.equal(canvasIssue(data, 0.12).billing, 'refunded');
  assert.equal(canvasIssue(data, 0.01).billing, 'refund_unconfirmed');
  assert.equal(canvasIssue({ ...data, lastCostUsd: 0 }).billing, 'not_charged');
  assert.equal(canvasIssue({ lastError: UPSTREAM_FAILED_ERROR }).retryable, false);
  assert.equal(canvasIssue({ lastError: 'content_policy_violation' }).retryable, false);
});

test('cards use only receipts bound to their current job, including zero-dollar operator receipts', () => {
  const data = { lastJobId: '6b2ba2bf925a7bb64088be2c', lastError: 'timeout', lastCostUsd: 0.12 };
  for (const [amount, billing] of [[0, 'not_charged'], [0.12, 'refunded'], [0.01, 'refund_unconfirmed']] as const) {
    const receipt = { ...data, lastRefundJobId: data.lastJobId, lastRefundedUsd: amount };
    assert.equal(canvasIssue(receipt).billing, billing);
    assert.equal(canvasIssue({ ...receipt, lastJobId: '6b2ba2bf925a7bb64088be2d' }).billing, 'refund_unconfirmed');
  }
  assert.equal(canvasIssue({ ...data, refundedAt: new Date() } as typeof data).billing, 'refund_unconfirmed');
});

test('a reservation supersedes old failures, and stale previews do not mask execution', () => {
  const wait = { flowRunId: 'a', canResolve: true, blockers: [] };
  assert.equal(canvasDisplayStatus('failed', wait, true), 'waiting');
  assert.equal(canvasDisplayStatus('failed', { ...wait, blockers:[{id:'p', reason:'failed'}] }, true), 'attention');
  for (const status of ['running','queued','failed'] as const) assert.equal(canvasDisplayStatus(status, undefined, true), status);
  assert.equal(canvasDisplayStatus('completed', undefined, true), 'outdated');
});
