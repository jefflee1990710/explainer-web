import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId, type ClientSession } from 'mongodb';
import type { CanvasProject } from '@/model/canvas';
import { historyDiff } from '@/service/canvas/history/diff';
import { readAgentRevision, previewCanvasRevision, restoreCanvasRevision, type CanvasHistoryDeps } from '@/service/canvas/history/restore';
import type { RevisionStep } from '@/service/canvas/history/reconstruct';

const base = {
  _id: new ObjectId(),
  clerkUserId: 'owner',
  title: 'Now',
  nodes: [{ id: 'n', type: 'prompt' as const, position: { x: 0, y: 0 }, data: { text: 'new', status: 'completed' as const } }],
  edges: [],
  groups: [{ id: 'g', title: 'Team', color: 'lime' as const, kind: 'explainer' as const, memberIds: ['n'], params: { characterId: 'c' } }],
  viewport: { x: 0, y: 0, zoom: 1 },
  resourceGrants: [],
  createdAt: new Date('2026-12-14T00:00:00Z'),
  updatedAt: new Date('2026-12-14T00:00:00Z'),
  historyVersion: 2,
} satisfies CanvasProject & { historyVersion: number };

function harness(doc: CanvasProject & { historyVersion?: number }, steps: RevisionStep[], saved: CanvasProject | null = { ...doc, title: 'saved' }) {
  const writes: unknown[] = [];
  const session = { tag: 'session' } as unknown as ClientSession;
  const deps: CanvasHistoryDeps = {
    projects: async () => ({ findOne: async () => doc }),
    revisions: async () => ({ find: () => ({ toArray: async () => steps }) }),
    write: async (...args) => { writes.push(args); return saved; },
    owns: async () => false,
    transact: async (work) => work(session),
  };
  return { deps, writes, session };
}

test('assistant reads only a prior revision, rejects stale versions and rechecks membership', async () => {
  const {deps,writes} = harness(base,[{version:2,changes:historyDiff({...base,title:'Old'},base)}]);
  const read = (current = 2) => readAgentRevision('owner',String(base._id),current,1,deps);
  assert.equal((await read())?.previous.title,'Old');
  assert.equal(await read(1),null);
  assert.equal(await read(3),null);
  let calls = 0;
  deps.projects = async () => ({findOne:async filter => {
    assert.deepEqual(filter,{_id:base._id,$or:[{clerkUserId:'owner'},{editorUserIds:'owner'}]});
    return ++calls === 1 ? base : null;
  }});
  assert.equal(await read(),null);
  assert.equal(calls,2);
  assert.equal(writes.length,0);
});

test('revision restore retrieves private artwork only from matching canvas jobs', async () => {
  const data = { modelId: 'scro:svg-image', outputUrl: 'https://blob.example/old.png', outputKind: 'image' as const };
  const prior = { ...base, nodes: [{ ...base.nodes[0], type: 'model' as const, data }] };
  const { deps, session } = harness(base, [{ version: 2, changes: historyDiff(prior, base) }]);
  const motionArtwork = { scene: { title: 'old' } };
  deps.artworkJobs = async (id, urls, transaction) => {
    assert.ok(id.equals(base._id));
    assert.deepEqual(urls, [data.outputUrl]);
    assert.equal(transaction, session);
    return [{ ...data, modelId: 'other', motionArtwork: { scene: 'wrong' } }, { ...data, motionArtwork }];
  };
  deps.write = async (_, update) => {
    assert.deepEqual(update.$set?.nodes?.[0].data.motionArtwork, motionArtwork);
    return base;
  };
  assert.ok((await restoreCanvasRevision('owner', String(base._id), 1, deps)).ok);
});

test('a running parallel group blocks revision restore even between waves', async () => {
  const flowRunId = 'parallel-12345678-1234-4123-8123-123456789abc';
  const { deps, writes } = harness({ ...base, parallelFlowRuns: { [flowRunId]: { flowRunId, status: 'running',
    currentWave: 1, totalWaves: 1, waveIndex: 0, waves: [['n']], activeWaveJobIds: [], failedNodeIds: [], startedAt: new Date(), updatedAt: new Date() } } },
    [{ version: 2, changes: historyDiff({ ...base, title: 'Then' }, base) }]);
  assert.deepEqual(await restoreCanvasRevision('owner', String(base._id), 1, deps), { ok: false, reason: 'running' });
  assert.equal(writes.length, 0);
});

test('preview and restore rebuild the older canvas as a new revision', async () => {
  const older = { ...base, title: 'Then', nodes: [{ id: 'n', type: 'prompt' as const, position: { x: 12, y: 0 }, data: { text: 'old' } }], groups: [{ ...base.groups![0], title: 'Old team' }] };
  const steps = [{ version: 2, changes: historyDiff(older, base) }];
  const { deps, writes, session } = harness(base, steps, { ...base, title: 'Then' });
  const preview = await previewCanvasRevision('owner', base._id.toHexString(), 1, deps);
  assert.equal(preview.ok, true);
  if (!preview.ok) return;
  assert.equal(preview.view.title, 'Then');
  assert.equal(preview.view.nodes[0].detail, 'old');
  assert.equal(preview.view.current, false);
  const restored = await restoreCanvasRevision('owner', base._id.toHexString(), 1, deps);
  assert.equal(restored.ok, true);
  const [filter, update, actor, source, writeSession] = writes[0] as [Record<string, unknown>, { $set: { title: string; nodes: CanvasProject['nodes']; groups: CanvasProject['groups'] } }, string, string, ClientSession];
  assert.equal(filter.historyVersion, 2);
  assert.equal(update.$set.title, 'Then');
  assert.equal(update.$set.nodes[0].data.text, 'old');
  assert.equal(update.$set.nodes[0].data.status, undefined);
  assert.equal(update.$set.groups?.[0].title, 'Old team');
  assert.equal(update.$set.groups?.[0].kind, 'explainer');
  assert.equal(actor, 'owner');
  assert.equal(source, 'restore');
  assert.equal(writeSession, session);
});

test('preview does not consult live group metadata and never writes', async () => {
  const steps = [{ version: 2, changes: [] }];
  const original = harness(base, steps);
  const changed = harness({ ...base, groups: [{ ...base.groups![0], kind: 'swap', collapsed: true, params: { characterId: 'live' } }] }, steps);
  const before = await previewCanvasRevision('owner', base._id.toHexString(), 1, original.deps);
  const after = await previewCanvasRevision('owner', base._id.toHexString(), 1, changed.deps);
  assert.deepEqual(after, before);
  assert.equal(original.writes.length + changed.writes.length, 0);
});

test('restore refuses the current version, a busy canvas, a gap, and an unauthorized resource', async () => {
  const steps = [{ version: 2, changes: historyDiff({ ...base, title: 'Then' }, base) }];
  const reason = async (deps: CanvasHistoryDeps, version: number) => {
    const result = await restoreCanvasRevision('owner', base._id.toHexString(), version, deps);
    assert.equal(result.ok, false);
    if (result.ok) throw new Error('expected restore to fail');
    return result.reason;
  };
  const current = harness(base, steps);
  assert.equal(await reason(current.deps, 2), 'current');
  assert.equal(current.writes.length, 0);
  const busy = harness({ ...base, nodes: [{ ...base.nodes[0], data: { text: 'new', status: 'running' } }] }, steps);
  assert.equal(await reason(busy.deps, 1), 'running');
  assert.equal(busy.writes.length, 0);
  const gap = harness(base, []);
  assert.equal(await reason(gap.deps, 1), 'gap');
  const owned = { ...base.nodes[0], data: { text: 'old', characterId: '507f1f77bcf86cd799439011' } };
  const forbidden = harness(base, [{ version: 2, changes: historyDiff({ ...base, nodes: [owned] }, base) }]);
  assert.equal(await reason(forbidden.deps, 1), 'forbidden');
  assert.equal(forbidden.writes.length, 0);
  const conflict = harness(base, steps, null);
  assert.equal(await reason(conflict.deps, 1), 'conflict');
});
