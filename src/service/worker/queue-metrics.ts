import type { WorkerTask, WorkerTaskLane } from '@/model/worker-task';
import { WAIT_FOR_START } from '@/service/generation/frame-jobs';

const minute = 60_000;
export const healthWindow = 60 * minute;
export const stallAfter = 3 * minute;
export const backlogAfter = 10 * minute;
export const failureLimit = 3;

type Timing = Pick<WorkerTask, 'status' | 'stage' | 'nextAttemptAt' | 'createdAt' | 'startedAt' | 'heartbeatAt' | 'lockedUntil' | 'attempts' | 'maxAttempts'>;

// A poll or retry starts a new eligibility window, not a new creation time.
export function taskTiming(task: Timing, now: Date) {
  const pending = task.status === 'pending';
  const running = task.status === 'in_progress';
  const parked = pending && (+task.nextAttemptAt >= +WAIT_FOR_START || /^parked$|^awaiting_/.test(task.stage ?? ''));
  const ready = pending && !parked && +task.nextAttemptAt <= +now;
  const started = task.startedAt;
  const beat = task.heartbeatAt ?? started ?? task.createdAt;
  const wait = ready ? +now - Math.max(+task.createdAt, +task.nextAttemptAt)
    : !pending && started ? Math.max(0, +started - Math.max(+task.createdAt, +task.nextAttemptAt)) : null;
  return {
    ready, parked, wait,
    delayed: pending && !parked && !ready,
    expired: running && (!task.lockedUntil || +task.lockedUntil < +now),
    stalled: running && +now - +beat >= stallAfter,
    retries: Math.max(0, task.attempts - (pending ? 0 : 1)),
  };
}

export function emptyLane(lane: WorkerTaskLane) {
  return { lane, ready: 0, delayed: 0, parked: 0, running: 0, expired: 0, stalled: 0,
    oldestWait: 0, retrying: 0, completed: 0, failed: 0, streak: 0, lastActivity: 0 };
}
export type LaneMetrics = ReturnType<typeof emptyLane>;

export function addActive(metrics: LaneMetrics, task: Timing, now: Date) {
  const timing = taskTiming(task, now);
  if (timing.parked) { metrics.parked++; return; }
  if (timing.ready) {
    metrics.ready++;
    metrics.oldestWait = Math.max(metrics.oldestWait, timing.wait ?? 0);
  } else if (timing.delayed) metrics.delayed++;
  else metrics.running++;
  if (timing.retries) metrics.retrying++;
  if (timing.expired) metrics.expired++;
  if (timing.stalled) metrics.stalled++;
  metrics.lastActivity = Math.max(metrics.lastActivity, task.heartbeatAt?.getTime() ?? task.startedAt?.getTime() ?? 0);
}

// Feed newest first so the first successful completion ends the failure streak.
export function addTerminal(lane: LaneMetrics, task: Pick<WorkerTask, 'status' | 'completedAt'>) {
  lane.lastActivity = Math.max(lane.lastActivity, task.completedAt?.getTime() ?? 0);
  if (task.status === 'completed') lane.completed++;
  else if (task.status === 'failed') {
    lane.failed++;
    if (!lane.completed) lane.streak++;
  }
}

export function queueWarnings(metrics: LaneMetrics, now: Date, options?: { gpuClosed: boolean }) {
  const wait = metrics.lane === 'gpu' && options?.gpuClosed ? 0 : metrics.oldestWait;
  const alerts: string[] = [];
  const lane = metrics.lane.toUpperCase();
  if (wait >= backlogAfter) alerts.push(`${lane} 積壓：${metrics.ready} 件可執行，最久等待 ${Math.floor(metrics.oldestWait / minute)} 分鐘`);
  if (metrics.expired) alerts.push(`${lane} 租約已過期或遺失：${metrics.expired} 件`);
  if (metrics.stalled) alerts.push(`${lane} 執行中任務逾 3 分鐘無心跳：${metrics.stalled} 件`);
  if (metrics.streak >= failureLimit) alerts.push(`${lane} 最近一小時連續失敗 ${metrics.streak} 件`);
  // GPU workers have no host pulse. Report absence of activity, not confirmed downtime.
  if (metrics.lane === 'gpu' && wait >= stallAfter && +now - metrics.lastActivity >= stallAfter) {
    alerts.push('GPU 有任務等待，近 3 分鐘未觀察到 Worker 活動');
  }
  return alerts;
}
