import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { MongoClient, ObjectId } from 'mongodb';
import { getClientPromise } from '@/dao/mongo';
import { canvasProjectsCollection, workerTasksCollection } from '@/dao';
import { mongoSharingRepository } from '@/dao/canvas-sharing';
import { recoverCanvasWorkerTasks } from '@/service/canvas/execution/worker-recovery';
import { enqueueWorkerTask } from './task-queue';
import { canvasFlowTask } from './canvas-flow-task';
import { startCanvasFlowRun, stopCanvasFlowRun } from '@/service/canvas/execution/flow/run';
import { runningFlows } from '@/service/canvas/core/active-flows';
import { nodeClaimFilter } from '@/service/canvas/execution/jobs/flow-claim';

test('local replica set: concurrent recovery deduplicates per flow and revocation keeps the other payer queued', {
  timeout: 60_000, skip: !existsSync('/usr/local/bin/mongod') && 'Local mongod is unavailable',
}, async () => {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const host = `127.0.0.1:${address.port}`;
  await new Promise<void>(resolve => server.close(() => resolve()));
  const dir = await mkdtemp(join(tmpdir(), 'scro-flow-test-'));
  const mongo = spawn('/usr/local/bin/mongod', ['--dbpath', dir, '--port', String(address.port), '--bind_ip', '127.0.0.1', '--replSet', 'flows', '--nounixsocket'], { stdio: 'ignore' });
  const direct = new MongoClient(`mongodb://${host}/?directConnection=true`, { serverSelectionTimeoutMS: 10_000 });
  let client: MongoClient | undefined;
  try {
    await direct.db('admin').command({ replSetInitiate: { _id: 'flows', members: [{ _id: 0, host }] } });
    process.env.MONGODB_URI = `mongodb://${host}/?replicaSet=flows`;
    process.env.MONGODB_DB = 'isolated_flows';
    client = await getClientPromise();
    const projects = await canvasProjectsCollection();
    const tasks = await workerTasksCollection();
    const _id = new ObjectId();
    const a = 'parallel-12345678-1234-4123-8123-123456789abc';
    const b = 'parallel-22345678-1234-4123-8123-123456789abc';
    const run = (flowRunId: string, runnerUserId: string) => ({ flowRunId, runnerUserId, status: 'running' as const,
      waves: [[flowRunId]], currentWave: 1, totalWaves: 1, waveIndex: 0, activeWaveJobIds: [], failedNodeIds: [], startedAt: new Date(), updatedAt: new Date() });
    await projects.insertOne({ _id, clerkUserId: 'owner', editorUserIds: ['editor'], title: 'test', edges: [], viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [a,b].map(id => ({ id, type: 'model' as const, position: { x: 0, y: 0 }, data: { status: 'queued' as const } })),
      parallelFlowRuns: { [a]: run(a, 'editor'), [b]: run(b, 'owner') }, createdAt: new Date(), updatedAt: new Date() });
    await Promise.all(Array.from({ length: 16 }, () => enqueueWorkerTask(canvasFlowTask(_id, a, 'editor'))));
    assert.equal(await tasks.countDocuments(), 1);
    await enqueueWorkerTask(canvasFlowTask(_id, a, 'owner'));
    assert.equal((await tasks.findOne({ targetId: String(_id) }))?.payload?.clerkUserId, 'editor');
    assert.equal(await recoverCanvasWorkerTasks(1, enqueueWorkerTask), 2);
    assert.equal(await tasks.countDocuments(), 2);
    await mongoSharingRepository.transaction(String(_id), tx => tx.saveEditors([]));
    const saved = await projects.findOne({ _id });
    assert.equal(saved?.parallelFlowRuns?.[a].status, 'stopped');
    assert.equal(saved?.parallelFlowRuns?.[b].status, 'running');
    assert.deepEqual(saved?.nodes.map(n => n.data.status), ['idle', 'queued']);
    assert.equal(await recoverCanvasWorkerTasks(1, enqueueWorkerTask), 1);
    assert.equal(await tasks.countDocuments(), 2);

    // Exercise Mongo reservations with real concurrent starts and no provider dispatch.
    const canvas = new ObjectId();
    await projects.insertOne({ _id: canvas, clerkUserId: 'owner', title: 'parallel', edges: [], viewport: { x: 0, y: 0, zoom: 1 },
      nodes: ['first', 'second', 'free'].map(id => ({ id, type: 'model' as const, position: { x: 0, y: 0 }, data: { modelId: 'test' } })),
      createdAt: new Date(), updatedAt: new Date() });
    const actor = { clerkUserId: 'owner', canvasId: String(canvas) };
    const start = (node: string) => startCanvasFlowRun({ ...actor, nodeIds: [node] }, { scheduleFlowTask: () => {} });
    const [first, second] = await Promise.all([start('first'), start('second')]);
    assert.ok(first.ok && second.ok, JSON.stringify([first, second]));
    assert.equal((await start('first')).ok, false);
    const canClaim = (id: string, flowId?: string) => projects.countDocuments({ _id: canvas, ...nodeClaimFilter(id, 'owner', flowId) });
    assert.equal(await canClaim('first'), 0);
    assert.equal(await canClaim('free'), 1);
    assert.equal(await canClaim('second', second.activeFlowRun.flowRunId), 1);
    await stopCanvasFlowRun({ ...actor, flowRunId: first.activeFlowRun.flowRunId });
    const remaining = runningFlows((await projects.findOne({ _id: canvas }))!);
    assert.deepEqual(remaining.map(run => run.flowRunId), [second.activeFlowRun.flowRunId]);
    assert.equal(await canClaim('first'), 1);
    assert.equal(await canClaim('second'), 0);
  } finally {
    await client?.close();
    await direct.close();
    if (mongo.exitCode === null) {
      const exited = once(mongo, 'exit');
      mongo.kill('SIGTERM');
      await exited;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
