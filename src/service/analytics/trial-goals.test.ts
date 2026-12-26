import test from 'node:test';
import assert from 'node:assert/strict';
import { trialWindow, trialGoals } from './trial-goals';

test('trial review starts at launch and closes after exactly 30 days', () => {
  assert.equal(trialWindow(undefined), null);
  assert.equal(trialWindow('invalid'), null);
  const start = '2026-12-27T00:00:00+08:00';
  assert.equal(trialWindow(start, new Date('2026-12-26T15:59Z'))?.active, false);
  assert.equal(trialWindow(start, new Date(start))?.active, true);
  assert.equal(trialWindow(start, new Date('2027-01-25T16:00Z'))?.finished, true);
  assert.deepEqual(trialGoals.map(goal => goal[3]), [90, 80, 40, 50, 10, 3]);
});
