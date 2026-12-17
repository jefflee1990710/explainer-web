import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MongoClient, ObjectId } from 'mongodb';
import { nodeClaimFilter } from './flow-claim';
import type { CanvasFlowRunState, CanvasProject } from '@/model/canvas';
import { submitCanvasNodeJob } from './submit';

const parallel = 'parallel-3d450956-b2d8-410e-a10e-576cc5bfc74a';
function run(flowRunId: string, runnerUserId: string, nodeId: string): CanvasFlowRunState {
  return { flowRunId, runnerUserId, status: 'running', waves: [['input'], [nodeId]], waitForNodeIds: ['input'],
    currentWave: 1, totalWaves: 2, waveIndex: 0, failedNodeIds: [], activeWaveJobIds: [], startedAt: new Date(), updatedAt: new Date() };
}
function fixture() {
  const secondary = run(parallel, 'editor', 'b');
  // An explicit request supersedes a prior wait for the same upstream node.
  secondary.waitForNodeIds?.push('extra');
  secondary.requestedNodeIds = ['extra'];
  const project = { _id: new ObjectId(), clerkUserId: 'owner', editorUserIds: ['editor'], title: 'test',
    createdAt: new Date(), updatedAt: new Date(), viewport: { x: 0, y: 0, zoom: 1 }, activeFlowRun: run('main', 'owner', 'a'),
    parallelFlowRuns: { [parallel]: secondary }, edges: [], nodes: ['a','b','input','extra'].map(id => ({ id, type: 'model',
      position: { x: 0, y: 0 }, data: { modelId: 'google:gemini-3.8-flash', prompt: 'Write a story' } })) } as CanvasProject;
  const submit = (nodeId: string, flowRunId?: string, clerkUserId = 'editor') => submitCanvasNodeJob({
    canvasId: project._id.toHexString(), clerkUserId, nodeId, flowRunId, deferWorker: true,
  }, { findCanvasProject: async () => project, persistCanvasSubmission: async () => true, getUserCreditUsd: async () => 10,
    hasGoogleStudioKey: () => true, findCompletedJobOutputs: async () => [] });
  return { project, secondary, submit };
}

test('only the reserving flow and its payer may submit its nodes', async () => {
  const { submit, secondary } = fixture();
  for (const id of ['a','b','extra']) assert.equal((await submit(id)).ok, false);
  assert.equal((await submit('a', 'main', 'owner')).ok, true);
  assert.equal((await submit('b', parallel)).ok, true);
  assert.equal((await submit('extra', parallel)).ok, true);
  assert.equal((await submit('b', parallel, 'owner')).ok, false);
  assert.equal((await submit('b', 'main', 'owner')).ok, false);
  assert.equal((await submit('input', parallel)).ok, false);
  assert.equal((await submit('input')).ok, true);
  secondary.failedNodeIds = ['b'];
  assert.equal((await submit('b')).ok, true);
  secondary.failedNodeIds = [];
  secondary.aborted = true;
  assert.equal((await submit('b', parallel)).ok, false);
  assert.equal((await submit('b')).ok, true);
});

test('parallel submissions check their own approval', async () => {
  const { submit, secondary } = fixture();
  secondary.assistantApproval = { settings: 'changed', costs: { b: null } };
  const result = await submit('b', parallel);
  assert.ok(!result.ok && /approval changed/.test(result.error));
  assert.equal((await submit('a', 'main', 'owner')).ok, true);
});

const mongod = ['/usr/local/bin/mongod', '/opt/homebrew/bin/mongod', '/usr/bin/mongod'].find(path => existsSync(path));
test('MongoDB serializes concurrent claims per node, including a reservation added after preflight', { skip: !mongod }, async () => {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>(resolve => server.close(() => resolve()));
  const dir = await mkdtemp(join(tmpdir(), 'canvas-claim-'));
  const db = spawn(mongod!, ['--dbpath', dir, '--port', String(address.port), '--bind_ip', '127.0.0.1', '--nounixsocket'], { stdio: 'ignore' });
  const client = new MongoClient(`mongodb://127.0.0.1:${address.port}`, { serverSelectionTimeoutMS: 10000 });
  try {
    const projects = client.db('isolated').collection<CanvasProject>('projects');
    const { project } = fixture();
    project.nodes[1].data.status = 'queued';
    const stale = nodeClaimFilter('b', 'editor');
    await projects.insertOne(project);
    const claim = async (filter: ReturnType<typeof nodeClaimFilter>) => (await projects.updateOne(filter, {
      $set: { 'nodes.$.data.status': 'queued', 'nodes.$.data.lastJobId': new ObjectId().toHexString() },
    })).modifiedCount;
    assert.equal(await claim(stale), 0);
    assert.equal(await claim(nodeClaimFilter('extra', 'editor')), 0);
    assert.equal(await claim(nodeClaimFilter('b', 'owner', parallel)), 0);
    assert.equal(await claim(nodeClaimFilter('b', 'owner', 'main')), 0);
    const claims = await Promise.all([claim(nodeClaimFilter('a', 'owner', 'main')), claim(nodeClaimFilter('input', 'editor')),
      ...Array.from({ length: 6 }, () => claim(nodeClaimFilter('b', 'editor', parallel)))]);
    assert.deepEqual(claims.slice(0, 2), [1, 1]);
    assert.equal(claims.slice(2).filter(Boolean).length, 1);
    const approval = { settings: 'approved', costs: { extra: 1 } };
    await projects.updateOne({}, { $set: { [`parallelFlowRuns.${parallel}.assistantApproval`]: approval } });
    const saved = await projects.findOne({});
    assert.ok(saved);
    assert.equal(await claim(nodeClaimFilter('extra', 'editor', parallel)), 0);
    assert.equal(await claim(nodeClaimFilter('extra', 'editor', parallel, { ...saved, approval })), 1);
  } finally {
    await client.close();
    if (db.exitCode === null && db.signalCode === null) {
      const exited = once(db, 'exit');
      db.kill();
      await exited;
    }
    await rm(dir, { recursive: true, force: true });
  }
});
