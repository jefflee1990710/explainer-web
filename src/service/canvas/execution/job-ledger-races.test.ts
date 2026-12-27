import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId, type ClientSession } from 'mongodb';
import type { CanvasJob } from '@/model/canvas';
import { ledgerStorage, createDefaultCanvasJobLedgerDeps, markJobCompleted, markJobFailed, markJobRunning, refundCanvasJobOnce } from './job-ledger';

function harness(provider: CanvasJob['provider'] = 'openrouter') {
  const original = { provider, _id: new ObjectId(), canvasId: new ObjectId(), nodeId: 'n', clerkUserId: 'u', status: 'running', chargedUsd: 1 } as CanvasJob;
  let stored = { ...original };
  let nodeStatus = 'running';
  let refundCount = 0;
  let noticeCount = 0;
  let failRevision = false;
  let tail = Promise.resolve();
  const session = { inTransaction: () => true } as ClientSession;
  const previous = { ...ledgerStorage };
  // Serialize transactions and roll back their writes, like MongoDB's conflict retry.
  const outputs: CanvasJob[] = [];
  Object.assign(ledgerStorage, {
    recordCommittedOutput: async (job: CanvasJob) => { outputs.push(job); },
    transaction: async (work: (session: ClientSession) => Promise<CanvasJob>) => {
      const before = tail;
      let release!: () => void;
      tail = new Promise<void>(resolve => { release = resolve; });
      await before;
      const jobSnapshot = { ...stored };
      const nodeSnapshot = nodeStatus;
      try { return await work(session); }
      catch (error) { stored = jobSnapshot; nodeStatus = nodeSnapshot; throw error; }
      finally { release(); }
    },
    jobs: async () => ({
      findOne: async () => ({ ...stored }),
      findOneAndUpdate: async (filter: { status?: string | { $in: string[] }; refundedAt?: unknown }, update: { $set: Partial<CanvasJob> }, options?: { session?: ClientSession }) => {
        if (typeof filter.status === 'object') assert.equal(options?.session, session);
        if (filter.status && (typeof filter.status === 'string' ? stored.status !== filter.status : !filter.status.$in.includes(stored.status))) return null;
        if (filter.refundedAt && stored.refundedAt) return null;
        stored = { ...stored, ...update.$set };
        return { ...stored };
      },
    }),
  });
  const deps = {
    ...createDefaultCanvasJobLedgerDeps(),
    refundCreditUsd: async () => { refundCount++; },
  };
  deps.updateCanvasNodeState = async ({ patch, session: actualSession, afterCommit }) => {
    assert.equal(actualSession, session);
    nodeStatus = patch.status!;
    if (failRevision) throw new Error('revision failed');
    afterCommit?.(async () => {
      assert.equal(stored.status, nodeStatus);
      noticeCount++;
    });
  };
  return {
    original, deps, outputs,
    complete: () => markJobCompleted(original, { outputUrl: 'mock:image', outputKind: 'image' }, deps),
    fail: () => markJobFailed(original, 'failed', deps),
    running: () => markJobRunning(original, {}, deps),
    state: () => ({ stored, nodeStatus, refundCount, noticeCount }),
    failRevision: (value: boolean) => { failRevision = value; },
    restore: () => Object.assign(ledgerStorage, previous),
  };
}

test('only a committed provider video notifies the operator once', async () => {
  for (const provider of ['openrouter', 'scro', 'ffmpeg'] as const) {
    const h = harness(provider);
    try {
      const notices: CanvasJob[] = [];
      const deps = { ...h.deps, notifyVideo: (job: CanvasJob) => { notices.push(job); } };
      const complete = () => markJobCompleted(h.original, { outputKind: 'video', outputUrl: 'mock:video' }, deps);
      h.failRevision(true);
      await assert.rejects(complete(), /revision failed/);
      assert.equal(notices.length, 0);
      h.failRevision(false);
      await Promise.all([complete(), complete()]);
      assert.equal(h.outputs.length, 1);
      assert.equal(h.outputs[0].status, 'completed');
      assert.equal(notices.length, provider === 'openrouter' ? 1 : 0);
    } finally { h.restore(); }
  }
});

for (const winner of ['completed', 'failed'] as const) {
  test(`${winner} wins concurrent stale terminal and running updates`, async () => {
    const h = harness();
    try {
      const results = await Promise.all(winner === 'completed'
        ? [h.complete(), h.fail(), h.running()]
        : [h.fail(), h.complete(), h.running()]);
      assert.ok(results.every(result => result.status === winner));
      const { stored, nodeStatus, refundCount, noticeCount } = h.state();
      assert.equal(stored.status, winner);
      assert.equal(nodeStatus, winner);
      assert.equal(refundCount, winner === 'failed' ? 1 : 0);
      assert.equal(noticeCount, 1);
    } finally { h.restore(); }
  });
}

test('revision failure rolls back job and node and can retry completion', async () => {
  const h = harness();
  try {
    h.failRevision(true);
    await assert.rejects(h.complete(), /revision failed/);
    assert.equal(h.state().stored.status, 'running');
    assert.equal(h.state().nodeStatus, 'running');
    assert.equal(h.state().noticeCount, 0);
    h.failRevision(false);
    assert.equal((await h.complete()).status, 'completed');
    assert.equal(h.state().nodeStatus, 'completed');
    assert.equal(h.state().noticeCount, 1);
  } finally { h.restore(); }
});

test('refund claims reject running and completed jobs and permit a failed retry only once', async () => {
  const h = harness();
  try {
    await refundCanvasJobOnce(h.original._id, 'u', h.deps);
    assert.equal(h.state().refundCount, 0);
    await markJobFailed(h.original, 'failed', h.deps, { skipRefund: true });
    await Promise.all([h.fail(), h.fail()]);
    assert.equal(h.state().refundCount, 1);
  } finally { h.restore(); }
  const completed = harness();
  try {
    await completed.complete();
    await refundCanvasJobOnce(completed.original._id, 'u', completed.deps);
    assert.equal(completed.state().refundCount, 0);
  } finally { completed.restore(); }
});
