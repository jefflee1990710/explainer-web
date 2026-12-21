import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId, type Collection } from 'mongodb';
import { canvasJobsCollection, workerTasksCollection } from '@/dao';
import { getClientPromise, getDb } from '@/dao/mongo';
import type { CanvasJob } from '@/model/canvas';
import type { WorkerTask } from '@/model/worker-task';
import { claimRender, fencedWriters, RenderLeaseLost } from './ffmpeg-lease';
import { markJobCompleted, markJobFailed } from './job-ledger';
import { executeWorkerTask } from '@/service/worker/task-executor';

// Only run against a dedicated loopback replica set, never the app's configured DB.
const port = process.env.CANVAS_RENDER_TEST_PORT;
test('one render owner, crash takeover, and transactional fencing of stale success and failure', { skip: !port }, async t => {
  assert.match(port!, /^\d{1,5}$/);
  process.env.MONGODB_URI = `mongodb://127.0.0.1:${port}/?replicaSet=canvasRenderTest`;
  process.env.MONGODB_DB = `render_test_${new ObjectId()}`;
  const db = await getDb();
  t.after(async () => { await db.dropDatabase(); await (await getClientPromise()).close(); });
  const jobs = await canvasJobsCollection() as Collection<CanvasJob & { renderLeaseUntil?: Date }>;
  const tasks = await workerTasksCollection();
  const job = { _id: new ObjectId(), clerkUserId: 'payer', nodeId: 'n', canvasId: new ObjectId(),
    status: 'queued', provider: 'ffmpeg', modelId: 'ffmpeg:rotate', chargedUsd: 0 } as CanvasJob;
  await jobs.insertOne(job);
  const task = { _id: new ObjectId(), workerId: 'owner', status: 'in_progress', lockedUntil: new Date(Date.now() + 60_000) } as WorkerTask;
  await tasks.insertOne(task);
  const race = await Promise.all([claimRender(job, task), claimRender(job, task)]);
  const first = race.find(Boolean);
  assert.ok(first);
  assert.equal(race.filter(Boolean).length, 1);
  assert.ok(await first.renew());
  // Both routes must yield to this lease, without polling a provider or starting a render.
  for (const kind of ['canvas_ffmpeg', 'canvas_node'] as const) {
    const result = await executeWorkerTask({ ...task, kind, targetId: job._id.toHexString() });
    assert.equal(result.outcome, 'requeue');
  }
  await jobs.updateOne({ _id: job._id }, { $set: { renderLeaseUntil: new Date(0) } });
  assert.equal(await first.renew(), false);
  const second = await claimRender(job, task);
  assert.ok(second);
  assert.notEqual(first.token, second.token);
  let writes = 0;
  const writers = {
    updateCanvasNodeState: async ({ session }: import('./job-ledger').UpdateCanvasNodeStateParams) => {
      assert.ok(session?.inTransaction());
      writes++;
    },
    updateCanvasJob: async () => assert.fail('job update must stay inside transaction'),
  };
  const output = { outputKind: 'video' as const, outputUrl: 'winner' };
  await assert.rejects(markJobCompleted(job, output, fencedWriters(first, writers)), RenderLeaseLost);
  await assert.rejects(markJobFailed(job, 'late', fencedWriters(first, writers), { skipRefund: true }), RenderLeaseLost);
  await tasks.updateOne({ _id: task._id }, { $set: { workerId: 'new-worker' } });
  assert.equal(await second.renew(), false);
  await assert.rejects(markJobCompleted(job, output, fencedWriters(second, writers)), RenderLeaseLost);
  assert.equal(writes, 0);
  await jobs.updateOne({ _id: job._id }, { $set: { renderLeaseUntil: new Date(0) } });
  const winner = await claimRender(job, { ...task, workerId: 'new-worker' });
  assert.ok(winner);
  await assert.rejects(markJobCompleted(job, output, fencedWriters(winner, {
    ...writers, updateCanvasNodeState: async () => { throw new Error('history error'); },
  })), /history error/);
  assert.equal((await jobs.findOne({ _id: job._id }))?.status, 'running');
  await markJobCompleted(job, output, fencedWriters(winner, writers));
  assert.equal(writes, 1);
  assert.equal((await jobs.findOne({ _id: job._id }))?.outputUrl, 'winner');
  assert.equal(await claimRender(job), null);
});
