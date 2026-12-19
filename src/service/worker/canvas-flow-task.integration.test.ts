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
import { canvasJobsCollection, canvasProjectsCollection, workerTasksCollection } from '@/dao';
import { mongoSharingRepository } from '@/dao/canvas-sharing';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { submitCanvasNodeJob } from '@/service/canvas/execution/jobs/submit';
import { recoverCanvasWorkerTasks } from '@/service/canvas/execution/worker-recovery';
import { enqueueWorkerTask } from './task-queue';
import { canvasFlowTask } from './canvas-flow-task';
import { startCanvasFlowRun, stopCanvasFlowRun } from '@/service/canvas/execution/flow/run';
import { runningFlows } from '@/service/canvas/core/active-flows';
import { nodeClaimFilter } from '@/service/canvas/execution/jobs/flow-claim';

test('local replica set: concurrent recovery deduplicates per flow and revocation keeps the other payer queued', {
  timeout: 60_000, skip: !existsSync('/usr/local/bin/mongod') && 'Local mongod is unavailable',
}, async (t) => {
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

    await t.test('an upstream change after preflight rolls back the claim before inserting a job', async () => {
      const id = new ObjectId();
      const jobs = await canvasJobsCollection();
      await projects.insertOne({ _id: id, clerkUserId: 'owner', title: 'upstream', viewport: { x: 0, y: 0, zoom: 1 },
        nodes: [
          { id: 'source', type: 'model', position: { x: 0, y: 0 }, data: { status: 'completed', outputUrl: 'old.mp4' } },
          { id: 'frame', type: 'model', position: { x: 1, y: 0 }, data: { modelId: 'ffmpeg:frame-grab' } },
        ],
        edges: [{ id: 'wire', source: 'source', sourceHandle: 'output', target: 'frame', targetHandle: 'video' }],
        createdAt: new Date(), updatedAt: new Date() });
      // Use a fixed preflight read while the submission transaction sees newer edits.
      let snapshot = await projects.findOne({ _id: id });
      const submit = () => submitCanvasNodeJob({ clerkUserId: 'owner', canvasId: String(id), nodeId: 'frame', deferWorker: true }, {
        findCanvasProject: async () => snapshot, getCatalog: async () => [...STATIC_CANVAS_MODELS], getUserCreditUsd: async () => 10,
      });
      await projects.updateOne({ _id: id }, { $set: { 'nodes.0.data.staleOutputUrl': 'old.mp4' } });
      const stale = await submit();
      assert.ok(!stale.ok && stale.upstreamPending, JSON.stringify(stale));
      await projects.updateOne({ _id: id }, { $set: { 'nodes.0.data.outputUrl': 'fresh.mp4' } });
      const replaced = await submit();
      assert.ok(!replaced.ok && replaced.upstreamPending);
      snapshot = await projects.findOne({ _id: id });
      const producer = { ...run('producer', 'owner'), rerunAll: true, waves: [['source', 'other']] };
      await projects.updateOne({ _id: id }, { $set: { activeFlowRun: producer } });
      const scheduled = await submit();
      assert.ok(!scheduled.ok && scheduled.upstreamPending);
      assert.equal((await projects.findOne({ _id: id }))?.nodes[1].data.lastJobId, undefined);
      assert.equal(await jobs.countDocuments({ canvasId: id }), 0);

      // An unrelated unfinished branch must not block the published source.
      await projects.updateOne({ _id: id }, { $set: { 'activeFlowRun.settledNodeIds': ['source'] } });
      const ready = await submit();
      assert.ok(ready.ok, JSON.stringify(ready));
      assert.equal(ready.job.inputSnapshot?.video, 'fresh.mp4');
      assert.equal(await jobs.countDocuments({ canvasId: id }), 1);
    });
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
