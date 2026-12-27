import { randomUUID } from 'node:crypto';
import { recordCommittedOutput } from '@/service/analytics/canvas-milestones';
import type { Collection } from 'mongodb';
import { canvasJobsCollection, workerTasksCollection } from '@/dao';
import type { WorkerTask } from '@/model/worker-task';
import { withCanvasHistoryTransaction } from '@/dao/canvas-revisions';
import type { CanvasJob } from '@/model/canvas';
import type { CanvasJobLedgerDeps, UpdateCanvasNodeStateParams } from './job-ledger';

// A worker task lease cannot exclude a different task kind targeting the same job.
type RenderJob = CanvasJob & { renderToken?: string; renderLeaseUntil?: Date };
type Writers = Pick<CanvasJobLedgerDeps, 'updateCanvasJob' | 'updateCanvasNodeState'>;
export type RenderLease = {
  token: string;
  renew: () => Promise<boolean>;
  publish: (node: UpdateCanvasNodeStateParams, update: Parameters<Writers['updateCanvasJob']>[2], writers: Writers) => Promise<void>;
};
export class RenderLeaseLost extends Error {}
export const RENDER_LEASE_MS = 120_000;

// Use the Mongo clock for both expiry and renewal. Never revive an expired owner.
export async function claimRender(job: CanvasJob, task?: Pick<WorkerTask, '_id' | 'workerId'>): Promise<RenderLease | null> {
  const tasks = task && await workerTasksCollection();
  const taskOwner = { _id: task?._id, workerId: task?.workerId, status: 'in_progress' as const,
    $expr: { $gt: ['$lockedUntil', '$$NOW'] } };
  const taskLive = async () => !tasks || Boolean(task?.workerId && await tasks.findOne(taskOwner, { projection: { _id: 1 } }));
  if (!await taskLive()) return null;
  const jobs = await canvasJobsCollection() as Collection<RenderJob>;
  const token = randomUUID();
  const identity = {
    _id: job._id, clerkUserId: job.clerkUserId, provider: 'ffmpeg' as const,
    refundedAt: { $exists: false }, fusedIntoJobId: job.fusedIntoJobId ?? { $exists: false },
  };
  const renewal = [{ $set: { renderLeaseUntil: { $add: ['$$NOW', RENDER_LEASE_MS] }, updatedAt: '$$NOW' } }];
  const claimed = await jobs.updateOne({
    ...identity, status: { $in: ['queued', 'running'] },
    $expr: { $lte: [{ $ifNull: ['$renderLeaseUntil', new Date(0)] }, '$$NOW'] },
  }, [...renewal, { $set: { status: 'running', renderToken: token } }]);
  if (!claimed.matchedCount) return null;
  const owner = {
    ...identity, status: 'running' as const, renderToken: token,
    $expr: { $gt: ['$renderLeaseUntil', '$$NOW'] },
  };
  return {
    token,
    renew: async () => await taskLive() && Boolean((await jobs.updateOne(owner, renewal)).matchedCount),
    async publish(node, update, writers) {
      let notify: (() => Promise<void>) | undefined;
      await withCanvasHistoryTransaction(async session => {
        notify = undefined;
        // A read alone would permit a concurrent queue takeover under snapshot isolation.
        if (tasks && !(await tasks.updateOne(taskOwner, { $currentDate: { updatedAt: true } }, { session })).matchedCount) {
          throw new RenderLeaseLost();
        }
        const changed = await jobs.updateOne(owner, {
          ...update, $unset: { ...update.$unset, renderToken: '', renderLeaseUntil: '' },
        }, { session });
        if (!changed.matchedCount) throw new RenderLeaseLost();
        await writers.updateCanvasNodeState({ ...node, session, afterCommit: fn => { notify = fn; } });
      });
      // Fenced renders bypass the default ledger writer. Count only a committed publication.
      if (update.$set?.status === 'completed') await recordCommittedOutput({ ...job, ...update.$set });
      await notify?.();
    },
  };
}

// Stage the ledger's node patch; only the fenced transaction may actually write it.
export function fencedWriters(lease: RenderLease, writers: Writers): Writers {
  let pending: UpdateCanvasNodeStateParams | undefined;
  return {
    updateCanvasNodeState: async node => { pending = node; },
    updateCanvasJob: async (_id, _user, update) => {
      if (!pending) throw new Error('Missing FFmpeg node transition');
      await lease.publish(pending, update, writers);
    },
  };
}
