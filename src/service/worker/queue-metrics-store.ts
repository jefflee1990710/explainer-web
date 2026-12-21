import { workerTasksCollection } from '@/dao/worker-tasks';
import type { WorkerTask } from '@/model/worker-task';
import { addActive, addTerminal, emptyLane, healthWindow } from './queue-metrics';

const timingProjection = { lane: 1, status: 1, stage: 1, createdAt: 1, nextAttemptAt: 1,
  startedAt: 1, lockedUntil: 1, heartbeatAt: 1, attempts: 1, maxAttempts: 1 };
export const dashboardProjection = { ...timingProjection, kind: 1, targetId: 1, error: 1, completedAt: 1, progress: 1 };

// Stream only timing fields; a large backlog must not load task payloads into cron.
export async function readQueueMetrics(now: Date) {
  const tasks = await workerTasksCollection();
  const lanes = { cpu: emptyLane('cpu'), gpu: emptyLane('gpu') };
  const active = tasks.find({ lane: { $in: ['cpu', 'gpu'] }, status: { $in: ['pending', 'in_progress'] } },
    { projection: timingProjection, maxTimeMS: 5000 });
  for await (const row of active) addActive(lanes[row.lane], row, now);

  // Sort by terminal transition, not task creation or a later maintenance write.
  const history = tasks.find<Pick<WorkerTask, 'lane' | 'status' | 'completedAt'>>({
    completedAt: { $gte: new Date(+now - healthWindow), $lte: now },
    status: { $in: ['failed', 'completed'] }, lane: { $in: ['cpu', 'gpu'] },
  }, { projection: { lane: 1, status: 1, completedAt: 1 }, maxTimeMS: 5000 }).sort({ completedAt: -1, _id: -1 });
  for await (const row of history) addTerminal(lanes[row.lane], row);
  return [lanes.cpu, lanes.gpu];
}
