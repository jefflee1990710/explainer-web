import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import type { CanvasJob } from '@/model/canvas';
import { markJobCompleted } from './job-ledger';

test('completion emits only after both revision and job commit', async () => {
  const job = { _id: new ObjectId(), canvasId: new ObjectId(), nodeId: 'node', clerkUserId: 'payer', chargedUsd: 1 } as CanvasJob;
  const calls: string[] = [];
  const settle = (fail: boolean) => markJobCompleted(job, { outputKind: 'image', outputUrl: 'mock' }, {
    updateCanvasNodeState: async ({ afterCommit }) => {
      calls.push('revision');
      afterCommit?.(async () => { calls.push('notify'); });
    },
    updateCanvasJob: async () => {
      if (fail) throw new Error('retry');
      calls.push('job');
    },
  });
  await assert.rejects(settle(true), /retry/);
  await settle(false);
  assert.deepEqual(calls, ['revision', 'revision', 'job', 'notify']);
});
