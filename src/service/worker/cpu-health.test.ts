import assert from 'node:assert/strict';
import test from 'node:test';
import { notifyOnce, shouldAlertCpu } from './cpu-health';

test('concurrent queue checks send once, throttle for one hour and release failed claims', async () => {
  const now = new Date('2026-12-21T06:00:00Z');
  let notifiedAt: Date | undefined;
  const collection = {
    findOne: async () => notifiedAt ? { notifiedAt } : null,
    updateOne: async (filter: { notifiedAt: Date }, update: { $set?: { notifiedAt: Date } }, options?: { upsert: boolean }) => {
      if (options?.upsert && notifiedAt) throw Object.assign(new Error('duplicate'), { code: 11000 });
      if (!options?.upsert && filter.notifiedAt !== notifiedAt) return { modifiedCount: 0 };
      notifiedAt = update.$set?.notifiedAt;
      return { modifiedCount: 1 };
    },
  } as unknown as Parameters<typeof notifyOnce>[0];
  let sent = 0;
  const check = (time: Date, success = true) => notifyOnce(collection, 'queue', time, () => 'queue', async () => {
    sent++;
    return success;
  });
  await Promise.all([check(now), check(now)]);
  await check(new Date(+now + 3599999));
  assert.equal(sent, 1);
  const later = new Date(+now + 3600000);
  await assert.rejects(check(later, false), /SMTP/);
  assert.equal(notifiedAt, undefined);
  await check(later);
  assert.equal(sent, 3);
});

test('CPU heartbeat tolerates restarts and suppresses repeated outage emails', () => {
  const now = new Date('2026-12-21T06:00:00Z');
  const ago = (minutes: number) => new Date(+now - minutes * 60000);
  assert.equal(shouldAlertCpu(null, now), true);
  assert.equal(shouldAlertCpu({ seenAt: ago(2) }, now), false);
  assert.equal(shouldAlertCpu({ seenAt: ago(3) }, now), true);
  assert.equal(shouldAlertCpu({ seenAt: ago(5), notifiedAt: ago(1) }, now), false);
  assert.equal(shouldAlertCpu({ seenAt: ago(5), notifiedAt: ago(60) }, now), true);
});
