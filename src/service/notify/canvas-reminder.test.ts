import assert from 'node:assert/strict';
import test from 'node:test';
import { reminderFilter } from './canvas-reminder';

test('only opted-in, unclaimed accounts aged 24 to under 48 hours qualify', () => {
  const filter = reminderFilter(new Date('2026-12-29T01:00Z'));
  assert.deepEqual(filter.createdAt, { $gt: new Date('2026-12-27T01:00Z'), $lte: new Date('2026-12-28T01:00Z') });
  assert.equal(filter.marketingEmailsAllowed, true);
  assert.equal(filter['marketingConsent.consented'], true);
  assert.deepEqual(filter.canvasReminderClaimedAt, { $exists: false });
  assert.deepEqual(filter.isBlocked, { $ne: true });
  assert.equal(filter.email.$regex.test('a@example.org,b@example.org'), false);
});
