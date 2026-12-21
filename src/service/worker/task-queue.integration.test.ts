import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ObjectId, type MongoClient } from 'mongodb';
import { workerTasksCollection } from '@/dao';
import { getClientPromise } from '@/dao/mongo';
import {
  buildWorkerTaskClaimFilter, canvasNodeTask, claimNextWorkerTask, completeWorkerTask,
  enqueueWorkerTask, failOrRetryWorkerTask, getWorkerQueueStats, requeueWorkerTaskForPoll,
  updateWorkerTaskProgress, wakeCanvasFlowWorkerTask,
} from './task-queue';

const binary = ['/usr/local/bin/mongod', '/opt/homebrew/bin/mongod', '/usr/bin/mongod'].find(path => existsSync(path));

test('isolated Mongo: active deduplication, delayed retries, pool isolation and stale claims', {
  timeout: 60_000, skip: !binary && 'Local mongod unavailable',
}, async () => {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>(resolve => server.close(() => resolve()));
  const dir = await mkdtemp(join(tmpdir(), 'scro-queue-test-'));
  const mongo = spawn(binary!, ['--dbpath', dir, '--port', String(address.port), '--bind_ip', '127.0.0.1', '--nounixsocket'], { stdio: 'ignore' });
  let client: MongoClient | undefined;
  try {
    process.env.MONGODB_URI = `mongodb://127.0.0.1:${address.port}/?directConnection=true`;
    process.env.MONGODB_DB = 'isolated_queue';
    client = await getClientPromise();
    const col = await workerTasksCollection();
    const now = new Date();
    const legacy = { kind: 'canvas_node' as const, targetId: 'old', lane: 'cpu' as const, status: 'pending' as const,
      dedupeKey: 'canvas_node:old', attempts: 0, maxAttempts: 2, createdAt: now, updatedAt: now, nextAttemptAt: now };
    await col.insertMany([{ ...legacy }, { ...legacy }]);
    await enqueueWorkerTask(canvasNodeTask('old', 'ffmpeg:trim'));
    assert.equal(await col.countDocuments(), 2);
    assert.equal(await col.countDocuments(buildWorkerTaskClaimFilter('cpu', now, false, 'ffmpeg')), 2);
    await col.deleteMany({ targetId: 'old' });

    const sequence = { ...canvasNodeTask(new ObjectId(), 'ffmpeg:sequence'), maxAttempts: 1 };
    const expired = await enqueueWorkerTask(sequence);
    await claimNextWorkerTask({ lane: 'cpu', workerId: 'crashed' });
    await col.updateOne({ _id: expired }, { $set: { lockedUntil: new Date(0) } });
    const replacement = await enqueueWorkerTask(sequence);
    assert.notEqual(String(replacement), String(expired));
    assert.equal((await col.findOne({ _id: expired }))?.status, 'failed');
    await col.deleteMany({ _id: { $in: [expired, replacement] } });

    const input = canvasNodeTask(new ObjectId(), 'ffmpeg:trim');
    const ids = await Promise.all(Array.from({ length: 24 }, () => enqueueWorkerTask(input)));
    assert.equal(new Set(ids.map(String)).size, 1);
    const taskId = ids[0]!;
    const claim = (workerId: string) => claimNextWorkerTask({ lane: 'cpu', workerId, pool: 'ffmpeg' });
    const first = { workerId: 'cpu#lease:1', taskId };
    const second = { workerId: 'cpu#lease:2', taskId };
    assert.equal(await claimNextWorkerTask({ lane: 'cpu', workerId: 'api', pool: 'api' }), null);
    assert.ok(await claim(first.workerId));
    await col.updateOne({ _id: taskId }, { $set: { lockedUntil: new Date(0) } });
    assert.equal(await updateWorkerTaskProgress(first), false);
    assert.equal(await completeWorkerTask(first), false);
    assert.ok(await claim(second.workerId));
    assert.equal(await requeueWorkerTaskForPoll({ ...first, delayMs: 5000 }), false);
    assert.equal(await failOrRetryWorkerTask({ ...first, error: 'stale' }), 'lost');
    assert.equal(await completeWorkerTask(first), false);
    assert.equal((await getWorkerQueueStats()).activeWorkers[0]?.workerId, 'cpu');
    assert.equal(await failOrRetryWorkerTask({ ...second, error: 'retry' }), 'retried');
    const retry = await col.findOne({ _id: taskId });
    assert.ok(retry && retry.nextAttemptAt > new Date());
    await enqueueWorkerTask({ ...input, payload: { modelId: 'wrong' }, nextAttemptAt: new Date(0) });
    assert.deepEqual(await col.findOne({ _id: taskId }), retry);
    assert.equal(await claim(first.workerId), null);
    await col.updateOne({ _id: taskId }, { $set: { nextAttemptAt: now } });
    assert.ok(await claim(first.workerId));
    assert.ok(await requeueWorkerTaskForPoll({ ...first, delayMs: 60_000 }));
    await enqueueWorkerTask(input);
    assert.equal(await claim(second.workerId), null);
    await col.updateOne({ _id: taskId }, { $set: { nextAttemptAt: now } });
    assert.ok(await claim(second.workerId));
    assert.ok(await completeWorkerTask(second));
    assert.notEqual(String(await enqueueWorkerTask(input)), String(taskId));
    await enqueueWorkerTask(canvasNodeTask('provider', 'google:gemini'));
    const event = { canvasId: 'flow', flowRunId: 'a', clerkUserId: 'runner' };
    const flowId = await enqueueWorkerTask({ kind: 'canvas_flow', targetId: 'flow', payload: event, nextAttemptAt: new Date(Date.now() + 60_000) });
    await wakeCanvasFlowWorkerTask({ ...event, clerkUserId: 'observer' });
    assert.equal(await claimNextWorkerTask({ lane: 'cpu', workerId: 'workflow', pool: 'workflow' }), null);
    await wakeCanvasFlowWorkerTask(event);
    for (const [pool, targetId] of [['api', 'provider'], ['workflow', 'flow'], ['ffmpeg', String(input.targetId)]] as const) {
      const task = await claimNextWorkerTask({ lane: 'cpu', workerId: pool, pool });
      assert.equal(task?.targetId, targetId);
    }
    await failOrRetryWorkerTask({ taskId: flowId, workerId: 'workflow', error: 'retry' });
    await wakeCanvasFlowWorkerTask(event);
    assert.equal(await claimNextWorkerTask({ lane: 'cpu', workerId: 'workflow', pool: 'workflow' }), null);
  } finally {
    await client?.close();
    if (mongo.exitCode === null) {
      const exited = once(mongo, 'exit');
      mongo.kill('SIGTERM');
      await exited;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
