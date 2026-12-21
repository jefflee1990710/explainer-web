import assert from 'node:assert/strict';
import { it } from 'node:test';
import { ObjectId, MongoClient } from 'mongodb';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canvasProjectsCollection } from '@/dao';
import type { CanvasJob, CanvasProject } from '@/model/canvas';
import type { WorkerTask } from '@/model/worker-task';
import { wakeCanvasFlowsForUpstreamChange } from './wake';
import { executeCanvasFlowTask, startCanvasFlowRun, startCanvasNodeAfterUpstream, stopCanvasFlowRun, type CanvasFlowWorkerDeps } from './run';

function fixture() {
  const project = {
    _id: new ObjectId(), clerkUserId: 'payer',
    nodes: ['a', 'b', 'c'].map(id => ({ id, type: 'model', position: { x: 0, y: 0 }, data: { modelId: 'example' } })),
    edges: [{ id: 'bc', source: 'b', target: 'c' }],
  } as CanvasProject;
  const params = { clerkUserId: 'payer', canvasId: project._id.toHexString() };
  const submitted: string[] = [];
  const deps: Partial<CanvasFlowWorkerDeps> = {
    findCanvasProject: async () => ({ ...project, activeFlowRun: structuredClone(project.activeFlowRun), parallelFlowRuns: structuredClone(project.parallelFlowRuns) }),
    setActiveFlowRun: async (_, __, run) => {
      if (run.flowRunId.startsWith('parallel-')) (project.parallelFlowRuns ??= {})[run.flowRunId] = run;
      else project.activeFlowRun = run;
    },
    scheduleFlowTask: () => {}, claimFlowStep: async () => true,
    submitNodeQueued: async ({ nodeId, flowRunId }) => {
      submitted.push(`${flowRunId}:${nodeId}`);
      return { ok: true, creditUsd: 1, job: { _id: new ObjectId(), nodeId, status: 'completed' } as CanvasJob };
    },
  };
  const start = (nodeIds?: string[]) => startCanvasFlowRun({ ...params, nodeIds }, deps);
  const step = (flowRunId: string) => executeCanvasFlowTask({
    _id: new ObjectId(), kind: 'canvas_flow', lane: 'cpu', status: 'in_progress',
    attempts: 1, maxAttempts: 5, nextAttemptAt: new Date(), createdAt: new Date(), updatedAt: new Date(),
    targetId: params.canvasId, payload: { clerkUserId: 'payer', flowRunId },
  } satisfies WorkerTask, deps);
  return { project, params, submitted, deps, start, step };
}

it('runs independent groups and finishes only the addressed scheduler', async () => {
  const { project, submitted, start, step } = fixture();
  const primary = await start(['a']);
  const second = await start(['b']);
  assert.ok(primary.ok && second.ok);
  const id = second.activeFlowRun.flowRunId;
  assert.match(id, /^parallel-[a-f0-9-]{36}$/);
  assert.equal((await start(['b'])).ok, false);
  assert.equal((await start()).ok, false);
  await step(id);
  assert.deepEqual(submitted, [`${id}:b`]);
  assert.equal(project.parallelFlowRuns?.[id]?.status, 'completed');
  assert.equal(project.activeFlowRun?.status, 'running');
});

it('wakes only affected flows using the reserved payer, once per change', async () => {
  const { project, start } = fixture();
  await start(['a']);
  const child = await start(['c']);
  assert.ok(child.ok);
  child.activeFlowRun.runnerUserId = 'editor';
  const calls: string[] = [];
  await wakeCanvasFlowsForUpstreamChange(project, ['b','b'], ({ flowRunId, clerkUserId }) => {
    calls.push(`${flowRunId}:${clerkUserId}`);
  });
  assert.deepEqual(calls, [`${child.activeFlowRun.flowRunId}:editor`]);
});

it('allows read-only waits but rejects busy writes and assistant overlap', async () => {
  const { project, start } = fixture();
  project.nodes[1]!.data.status = 'running';
  assert.equal((await start(['b'])).ok, false);
  assert.equal((await start(['c'])).ok, true);
  project.nodes[1]!.data.status = 'idle';
  assert.equal((await start(['b'])).ok, true);
  project.activeFlowRun!.assistantApproval = { settings: '', costs: {} };
  assert.equal((await start(['a'])).ok, false);
});

it('observes an outdated input outside the group without rerunning or charging it', async () => {
  const { project, start, step, submitted } = fixture();
  const source = project.nodes[1]!.data;
  Object.assign(source, { status: 'completed', outputUrl: 'old.txt', staleOutputUrl: 'old.txt', text: 'old' });
  const group = await start(['a', 'c']);
  assert.ok(group.ok);
  const { flowRunId, waitForNodeIds } = group.activeFlowRun;
  assert.deepEqual(waitForNodeIds, ['b']);
  await step(flowRunId);
  await step(flowRunId);
  assert.deepEqual(submitted, [`${flowRunId}:a`]);
  source.outputUrl = 'new.txt';
  source.text = 'new';
  await step(flowRunId);
  assert.deepEqual(submitted, [`${flowRunId}:a`, `${flowRunId}:c`]);
});

it('waits for a scheduled writer even when it may reuse a cached output', async () => {
  const { project, start, step, submitted } = fixture();
  Object.assign(project.nodes[1]!.data, { status: 'completed', outputUrl: 'current.png' });
  const producer = await start(['b']);
  const consumer = await start(['c']);
  assert.ok(producer.ok && consumer.ok);
  const result = await step(consumer.activeFlowRun.flowRunId);
  assert.ok(result.outcome === 'requeue' && result.stage === 'waiting' && result.delayMs > 3000);
  assert.deepEqual(submitted, []);
  await step(producer.activeFlowRun.flowRunId);
  await step(consumer.activeFlowRun.flowRunId);
  assert.deepEqual(submitted, [`${consumer.activeFlowRun.flowRunId}:c`]);
});

it('waits for another group’s scheduled rerun before it has a queued job', async () => {
  const { project, params, deps, start, step, submitted } = fixture();
  const source = project.nodes[1]!.data;
  Object.assign(source, { status: 'completed', outputUrl: 'first.png' });
  const producer = await startCanvasFlowRun({ ...params, nodeIds: ['b'], rerunAll: true }, deps);
  const consumer = await start(['c']);
  assert.ok(producer.ok && consumer.ok);
  assert.deepEqual(consumer.activeFlowRun.waitForNodeIds, ['b']);
  await step(consumer.activeFlowRun.flowRunId);
  assert.deepEqual(submitted, []);
  await step(producer.activeFlowRun.flowRunId);
  source.outputUrl = 'second.png';
  await step(consumer.activeFlowRun.flowRunId);
  assert.deepEqual(submitted, [`${producer.activeFlowRun.flowRunId}:b`, `${consumer.activeFlowRun.flowRunId}:c`]);
});

it('keeps a full run exclusive even when a new node is added', async () => {
  const { project, start } = fixture();
  assert.ok((await start()).ok);
  project.nodes.push({ ...project.nodes[0]!, id: 'new' });
  assert.equal((await start(['new'])).ok, false);
});

it('routes downstream requests and targeted stops to the parallel group', async () => {
  const { params, deps, start } = fixture();
  await start(['a']);
  const second = await start(['b']);
  assert.ok(second.ok);
  const flowRunId = second.activeFlowRun.flowRunId;
  const ids: (string | undefined)[] = [];
  deps.getCatalog = async () => [{ id: 'example', providerModelId: 'example', inputs: [], output: { type: 'video' } }] as never;
  deps.requestFlowNode = async (_, __, id) => { ids.push(id); return true; };
  deps.abortFlowRun = async (_, __, id) => { ids.push(id); };
  const response = await startCanvasNodeAfterUpstream({ ...params, nodeId: 'c' }, deps);
  assert.ok(response?.ok);
  assert.equal(response.activeFlowRun.flowRunId, flowRunId);
  await stopCanvasFlowRun({ ...params, flowRunId }, deps);
  assert.deepEqual(ids, [flowRunId, flowRunId]);
});

const mongod = ['/usr/local/bin/mongod', '/opt/homebrew/bin/mongod', '/usr/bin/mongod'].find(path => existsSync(path));
it('serializes conflicting reservations, concurrent leases and targeted cancellation in MongoDB', { skip: !mongod }, async () => {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>(resolve => server.close(() => resolve()));
  const dir = await mkdtemp(join(tmpdir(), 'canvas-flow-'));
  const db = spawn(mongod!, ['--dbpath', dir, '--port', String(address.port), '--bind_ip', '127.0.0.1', '--nounixsocket'], { stdio: 'ignore' });
  const client = new MongoClient(`mongodb://127.0.0.1:${address.port}`, { serverSelectionTimeoutMS: 10000 });
  const state = globalThis as typeof globalThis & { _mongoClientPromise?: Promise<MongoClient>; _mongoClient?: MongoClient };
  assert.equal(state._mongoClientPromise, undefined);
  state._mongoClientPromise = client.connect();
  try {
    const projects = await canvasProjectsCollection();
    const { project, params, deps, start, step } = fixture();
    delete deps.findCanvasProject;
    delete deps.setActiveFlowRun;
    delete deps.claimFlowStep;
    await projects.insertOne(project);
    const [a, b] = await Promise.all([start(['a']), start(['b'])]);
    assert.ok(a.ok && b.ok);
    const [primary, secondary] = [a.activeFlowRun.flowRunId, b.activeFlowRun.flowRunId].sort();
    const claims = await Promise.all([start(['c']), start(['c'])]);
    assert.equal(claims.filter(result => result.ok).length, 1);
    const third = claims.find(result => result.ok);
    assert.ok(third?.ok);
    await projects.updateOne({}, { $set: { 'nodes.2.data.status': 'queued', 'nodes.0.data.status': 'queued' } });
    await stopCanvasFlowRun({ ...params, flowRunId: third.activeFlowRun.flowRunId! });
    const stopped = await projects.findOne({});
    assert.equal(stopped?.nodes[2]?.data.status, 'idle');
    assert.equal(stopped?.nodes[0]?.data.status, 'queued');
    await Promise.all([step(primary!), step(secondary!)]);
    const done = await projects.findOne({});
    assert.equal(done?.activeFlowRun?.status, 'completed');
    assert.equal(done?.parallelFlowRuns?.[secondary!]?.status, 'completed');
  } finally {
    delete state._mongoClientPromise;
    delete state._mongoClient;
    await client.close();
    if (db.exitCode === null && db.signalCode === null) {
      const exited = once(db, 'exit');
      db.kill();
      await exited;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
