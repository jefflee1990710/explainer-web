import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldAlertCpu } from './cpu-health';

test('CPU heartbeat tolerates restarts and suppresses repeated outage emails', () => {
  const now = new Date('2026-12-21T06:00:00Z');
  const ago = (minutes: number) => new Date(+now - minutes * 60000);
  assert.equal(shouldAlertCpu(null, now), true);
  assert.equal(shouldAlertCpu({ seenAt: ago(2) }, now), false);
  assert.equal(shouldAlertCpu({ seenAt: ago(3) }, now), true);
  assert.equal(shouldAlertCpu({ seenAt: ago(5), notifiedAt: ago(1) }, now), false);
  assert.equal(shouldAlertCpu({ seenAt: ago(5), notifiedAt: ago(60) }, now), true);
});
