import {
  extendJobsCollection,
  generationJobsCollection,
  jutsuJobsCollection,
  teleportJobsCollection,
  workerTasksCollection,
} from '@/dao';
import { recoverCanvasWorkerTasks } from '@/service/canvas/execution/worker-recovery';
import { enqueueWorkerTask, ensureWorkerTaskIndexes } from './task-enqueue';

// Preserve the public queue entry point for both web and standalone worker callers.
export * from './task-enqueue';
export * from './task-lease';

export async function getWorkerQueueStats() {
  await ensureWorkerTaskIndexes();
  const col = await workerTasksCollection();
  const [pendingGpu, pendingCpu, inProgressGpu, inProgressCpu, recentWorkers] = await Promise.all([
    col.countDocuments({ lane: 'gpu', status: 'pending' }),
    col.countDocuments({ lane: 'cpu', status: 'pending' }),
    col.countDocuments({ lane: 'gpu', status: 'in_progress' }),
    col.countDocuments({ lane: 'cpu', status: 'in_progress' }),
    col.aggregate<{ _id: string; lastHeartbeat: Date; activeCount: number }>([
      { $match: { workerId: { $exists: true, $ne: '' }, heartbeatAt: { $gte: new Date(Date.now() - 600_000) } } },
      { $group: {
        // Collapse per-claim fencing IDs back to the stable operator-facing worker ID.
        _id: { $arrayElemAt: [{ $split: ['$workerId', '#lease:'] }, 0] },
        lastHeartbeat: { $max: '$heartbeatAt' },
        activeCount: { $sum: { $cond: [{ $eq: ['$status', 'in_progress'] }, 1, 0] } },
      } },
    ]).toArray(),
  ]);
  return {
    pending: { gpu: pendingGpu, cpu: pendingCpu },
    inProgress: { gpu: inProgressGpu, cpu: inProgressCpu },
    activeWorkers: recentWorkers.map(w => ({
      workerId: w._id, lastHeartbeat: w.lastHeartbeat.toISOString(), activeCount: w.activeCount,
    })),
  };
}

// Re-attach orphaned domain jobs without advancing existing retries or provider polls.
export async function syncPendingDomainJobsToWorkerQueue(limit = 50): Promise<{ enqueued: number }> {
  await ensureWorkerTaskIndexes();
  const [genCol, jutsuCol, teleCol, extCol] = await Promise.all([
    generationJobsCollection(), jutsuJobsCollection(), teleportJobsCollection(), extendJobsCollection(),
  ]);
  const now = new Date();
  const [pendingGens, inflightGens, activeJutsus, activeTeleports, activeExtends] = await Promise.all([
    genCol.find({ status: 'pending', nextAttemptAt: { $lte: now } }).sort({ createdAt: 1 }).limit(limit).toArray(),
    genCol.find({ status: { $in: ['queued', 'in_progress'] } }).sort({ updatedAt: 1 }).limit(limit).toArray(),
    jutsuCol.find({ status: 'rendering' }).limit(limit).toArray(),
    teleCol.find({ status: 'rendering' }).limit(limit).toArray(),
    extCol.find({ status: 'rendering' }).limit(limit).toArray(),
  ]);
  let enqueued = 0;
  for (const job of pendingGens) {
    if (!job._id) continue;
    await enqueueWorkerTask({
      kind: 'generation_submit', targetId: job._id, generationKind: job.kind, nextAttemptAt: job.nextAttemptAt ?? now,
    });
    enqueued++;
  }
  for (const job of inflightGens) {
    if (!job._id) continue;
    const useComfy = Boolean(job.statusUrl?.startsWith('comfy://prompt/'));
    await enqueueWorkerTask({
      kind: 'generation_refresh', targetId: job._id, lane: useComfy ? 'gpu' : 'cpu', generationKind: job.kind, useComfy,
    });
    enqueued++;
  }
  for (const [kind, jobs] of [
    ['jutsu_swap', activeJutsus], ['teleport', activeTeleports], ['extend', activeExtends],
  ] as const) {
    for (const job of jobs) {
      if (!job._id) continue;
      await enqueueWorkerTask({ kind, targetId: job._id });
      enqueued++;
    }
  }
  enqueued += await recoverCanvasWorkerTasks(limit, enqueueWorkerTask);
  return { enqueued };
}
