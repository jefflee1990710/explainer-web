import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId, type Collection } from 'mongodb';
import type { CanvasJob, CanvasProject, CanvasFlowRunState } from '@/model/canvas';
import type { EnqueueWorkerTaskInput } from '@/service/worker/task-queue';
import { recoverCanvasWorkerTasks } from './worker-recovery';

const parallel = 'parallel-12345678-1234-4123-8123-123456789abc';
const run = (flowRunId: string, runnerUserId?: string): CanvasFlowRunState => ({
  flowRunId, runnerUserId, status: 'running', currentWave: 1, totalWaves: 1, waveIndex: 0,
  waves: [['node']], activeWaveJobIds: [], failedNodeIds: [], startedAt: new Date(), updatedAt: new Date(),
});

test('recovery schedules every live flow with its persisted payer, including parallel-only projects', async () => {
  const canvas = { _id: new ObjectId(), clerkUserId: 'owner', editorUserIds: ['editor'],
    parallelFlowRuns: { [parallel]: run(parallel, 'editor'), stopped: { ...run('stopped'), status: 'stopped' },
      aborted: { ...run('aborted'), aborted: true } } };
  for (const activeFlowRun of [run('primary'), undefined]) {
    const tasks: EnqueueWorkerTaskInput[] = [];
    const cursor = { sort(){return this;}, limit(){return this;}, async toArray(){return [];} };
    const count = await recoverCanvasWorkerTasks(1, async input => tasks.push(input), {
      jobs: async () => ({ find: () => cursor }) as unknown as Collection<CanvasJob>,
      projects: async () => ({ find: () => ({ limit: () => ({ toArray: async () => [{ ...canvas, activeFlowRun }] }) }) }) as unknown as Collection<CanvasProject>,
    });
    assert.equal(count, activeFlowRun ? 2 : 1);
    assert.deepEqual(tasks.map(t => [t.targetId, t.dedupeKey, t.payload]), [
      ...(activeFlowRun ? [[canvas._id, 'canvas_flow:primary', { flowRunId: 'primary', clerkUserId: 'owner' }]] : []),
      [canvas._id, `canvas_flow:${parallel}`, { flowRunId: parallel, clerkUserId: 'editor' }],
    ]);
  }
});
