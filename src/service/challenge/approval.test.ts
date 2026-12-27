import assert from 'node:assert/strict';
import test from 'node:test';
import { approveInTransaction } from './approval';
import type { Entry } from './entries';

// In-memory transaction commits staged changes only when the callback returns.
function fixture(blocked = false, failCredit = false) {
  const entry: Entry = {
    _id: 'participant', jobId: '123456789012345678901234', modelId: 'video',
    url: 'https://x.com/test/status/123', postId: '123', videoUrl: 'https://test.blob.vercel-storage.com/movie.mp4',
    chargedUsd: 0.5, runUsd: 1, generatedAt: '2020-01-01', createdAt: new Date('2020-01-01'),
  };
  const user = { _id: 'account', clerkUserId: entry._id, isBlocked: blocked, creditUsd: 2.5,
    bonusCreditUsd: 1, creditLimitUsd: 4, trialCreditUsd: 0.8 };
  type Args = Parameters<typeof approveInTransaction>;
  let writes: (() => void)[] = [];
  const session = { async withTransaction(run: () => Promise<string>) {
    writes = [];
    const result = await run();
    writes.forEach(commit => commit());
    return result;
  } } as unknown as Args[0];
  const collection = {
    findOne(filter: Record<string, unknown>, options: { session: unknown }) {
      assert.equal(options.session, session);
      assert.equal(filter._id, entry._id);
      assert.deepEqual(filter.approved, { $ne: true });
      assert.deepEqual(filter.participationBonusAt, { $exists: false });
      return entry.approved || entry.participationBonusAt ? null : entry;
    },
    updateOne(filter: Record<string, unknown>, update: { $set: Partial<Entry> }, options: { session: unknown }) {
      assert.ok(this.findOne(filter, options));
      writes.push(() => Object.assign(entry, update.$set));
      return { matchedCount: 1 };
    },
  };
  const users = {
    findOne(filter: unknown, options: { session: unknown }) {
      assert.equal(options.session, session);
      assert.deepEqual(filter, { clerkUserId: entry._id });
      return user;
    },
    updateOne(filter: unknown, update: { $set: Partial<typeof user> }, options: { session: unknown }) {
      assert.equal(options.session, session);
      assert.deepEqual(filter, { _id: user._id, clerkUserId: entry._id, isBlocked: { $ne: true } });
      assert.deepEqual(Object.keys(update.$set).sort(), ['bonusCreditUsd', 'creditLimitUsd', 'creditMigratedAt', 'creditUsd', 'updatedAt']);
      writes.push(() => Object.assign(user, update.$set));
      return { matchedCount: failCredit ? 0 : 1 };
    },
  };
  const approve = () => approveInTransaction(session, collection as unknown as Args[1], users as unknown as Args[2], entry._id, 'admin');
  return { entry, user, approve };
}

test('manual review after deadline credits only the permanent wallet once', async () => {
  const { entry, user, approve } = fixture();
  assert.equal(await approve(), 'approved');
  assert.equal(entry.approvedBy, 'admin');
  assert.equal(entry.approved, true);
  assert.ok(entry.participationBonusAt instanceof Date);
  assert.equal(await approve(), 'not-pending');
  entry.approved = false;
  assert.equal(await approve(), 'not-pending');
  assert.deepEqual([user.creditUsd, user.bonusCreditUsd, user.creditLimitUsd, user.trialCreditUsd], [3.5, 2, 5, 0.8]);
});

test('blocked accounts and over-budget submissions stay pending', async () => {
  for (const blocked of [true, false]) {
    const { entry, user, approve } = fixture(blocked);
    if (!blocked) entry.runUsd = 1.0001;
    assert.equal(await approve(), blocked ? 'unavailable' : 'invalid');
    assert.equal(entry.approved, undefined);
    assert.equal(user.creditUsd, 2.5);
  }
});

test('wallet write failure aborts approval and bonus marker', async () => {
  const { entry, user, approve } = fixture(false, true);
  await assert.rejects(approve(), /abort approval/);
  assert.equal(entry.approved, undefined);
  assert.equal(entry.participationBonusAt, undefined);
  assert.equal(user.creditUsd, 2.5);
});
