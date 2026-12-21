import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { getClientPromise, getDb } from '@/dao/mongo';
import { canvasJobsCollection } from '@/dao';
import type { CanvasJob } from '@/model/canvas';
import * as ledger from './job-ledger';

test('the production claim refuses to mark a refund without a transaction', async () => {
  const deps = ledger.createDefaultCanvasJobLedgerDeps();
  await assert.rejects(deps.claimCanvasJobRefund(new ObjectId(), 'payer', new Date()), /requires a transaction/);
});

// Opt in only on a dedicated loopback replica set; never use the app's configured database.
const port = process.env.CANVAS_REFUND_TEST_PORT;
test('refund commits wallet, receipt and marker once; recovery only picks up new eligible failures', { skip: !port }, async t => {
  assert.match(port!, /^\d{1,5}$/);
  process.env.MONGODB_URI = `mongodb://127.0.0.1:${port}/?replicaSet=canvasRefundTest`;
  process.env.MONGODB_DB = `refund_test_${new ObjectId()}`;
  const db = await getDb();
  t.after(async () => { await db.dropDatabase(); await (await getClientPromise()).close(); });
  const jobs = await canvasJobsCollection();
  const users = db.collection<{ clerkUserId: string; email?: string; creditUsd: number; bonusCreditUsd: number }>('users');
  const events = db.collection<{ _id: ObjectId; refundedUsd: number }>('canvas_refund_events');
  const create = async (clerkUserId = 'payer', status: CanvasJob['status'] = 'running') => {
    const job = { _id: new ObjectId(), canvasId: new ObjectId(), nodeId: 'n', clerkUserId, status, chargedUsd: 0.1234 } as CanvasJob;
    await jobs.insertOne(job);
    return job;
  };
  const deps = { updateCanvasNodeState: async () => {} };
  const interrupted = await create();
  await assert.rejects(ledger.markJobFailed(interrupted, 'timeout', deps), /wallet/i);
  assert.equal((await jobs.findOne({ _id: interrupted._id }))?.refundedAt, undefined);
  assert.equal(await events.countDocuments(), 0);
  await users.insertOne({ clerkUserId: 'payer', creditUsd: 1, bonusCreditUsd: 0.4 });
  const skipped = await create();
  await ledger.markJobFailed(skipped, 'follower', deps, { skipRefund: true });
  assert.equal((await ledger.refundCanvasJobOnce(skipped._id, 'payer')).refunded, false);
  await create('payer', 'failed'); // Legacy failures have no reliable refund intent.
  const crashed = await create();
  const fifo = db.collection<{ _id: string; clerkUserId: string; allocatedUsd: number; allocatedAmountCents: number; refundedUnits: number; refundedCents: number }>('affiliate_fifo_receipts');
  await fifo.insertOne({ _id: 'original', clerkUserId: 'payer', allocatedUsd: 0.1234, allocatedAmountCents: 10, refundedUnits: 0, refundedCents: 0 });
  await jobs.updateOne({ _id: crashed._id }, { $set: { spendEventKey: 'original' } });
  await assert.rejects(ledger.markJobFailed(crashed, 'timeout', {
    updateCanvasNodeState: async ({ afterCommit }) => afterCommit?.(async () => { throw new Error('interrupted'); }),
  }), /interrupted/);
  const sweeps = await Promise.all([ledger.reconcilePendingCanvasRefunds(), ledger.reconcilePendingCanvasRefunds()]);
  assert.equal(sweeps[0].refunded + sweeps[1].refunded, 2);
  assert.equal((await ledger.reconcilePendingCanvasRefunds()).scanned, 0);
  assert.equal(await events.countDocuments(), 2);
  assert.equal((await events.findOne({ _id: crashed._id }))?.refundedUsd, 0.1234);
  assert.equal((await jobs.findOne({ _id: crashed._id }))?.refundedUsd, 0.1234);
  assert.ok((await jobs.findOne({ _id: crashed._id }))?.refundedAt);
  assert.equal((await fifo.findOne({ _id: 'original' }))?.refundedUnits, 1234);
  await jobs.updateOne({ _id: crashed._id }, { $unset: { refundedAt: '' } });
  assert.equal((await ledger.refundCanvasJobOnce(crashed._id, 'payer')).alreadyRefunded, true);
  assert.ok((await jobs.findOne({ _id: crashed._id }))?.refundedAt);
  // A rejected event insert after the wallet write must roll back both wallet and marker.
  await db.command({ collMod: 'canvas_refund_events', validator: { refundedUsd: { $eq: 0 } } });
  const rejected = await create();
  await assert.rejects(ledger.markJobFailed(rejected, 'timeout', deps), /validation/i);
  assert.equal((await jobs.findOne({ _id: rejected._id }))?.refundedAt, undefined);
  const wallet = await users.findOne({ clerkUserId: 'payer' });
  assert.equal(wallet?.creditUsd, 1.2468);
  assert.equal(wallet?.bonusCreditUsd, 0.4);
  await users.insertOne({ clerkUserId: 'operator', email: 'jeff.lee.1990710@gmail.com', creditUsd: 1, bonusCreditUsd: 0 });
  const operator = await create('operator');
  await ledger.markJobFailed(operator, 'timeout', deps);
  assert.equal((await users.findOne({ clerkUserId: 'operator' }))?.creditUsd, 1);
  assert.equal((await events.findOne({ _id: operator._id }))?.refundedUsd, 0);
});
