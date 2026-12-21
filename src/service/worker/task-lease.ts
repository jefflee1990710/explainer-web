import { ObjectId, type Filter } from 'mongodb';
import { workerTasksCollection } from '@/dao';
import type { WorkerTask, WorkerTaskLane } from '@/model/worker-task';
import { ensureWorkerTaskIndexes } from './task-enqueue';

export const WORKER_DEFAULT_LEASE_MS = 5 * 60 * 1000;
export const WORKER_GPU_LEASE_MS = 25 * 60 * 1000;

export function computeWorkerRetryBackoffMs(attempt: number): number {
  return Math.min(300_000, 5_000 * 3 ** (Math.max(1, Math.floor(attempt)) - 1));
}

export type CpuPool = 'ffmpeg' | 'api' | 'workflow';

// Unlabelled legacy nodes may run FFmpeg. Never let them bypass its concurrency limit.
const heavy: Filter<WorkerTask>[] = [
  { kind: { $in: ['canvas_ffmpeg', 'canvas_proxy', 'reel_concat', 'final_render'] } },
  { kind: 'canvas_node', 'payload.modelId': /^ffmpeg:/ },
  { kind: 'canvas_node', 'payload.modelId': null },
];
const workflow: Filter<WorkerTask> = {
  kind: { $in: ['canvas_flow', 'storyboard_phase_a', 'storyboard_still', 'clip_generate', 'director_job'] },
};
const pools: Record<CpuPool, Filter<WorkerTask>> = {
  ffmpeg: { $and: [{ $or: heavy }] },
  workflow,
  api: { $nor: [...heavy, workflow] },
};

export function buildWorkerTaskClaimFilter(
  lane: WorkerTaskLane, now: Date = new Date(), sequenceOnly = false, pool?: CpuPool,
): Filter<WorkerTask> & { $or: Array<Filter<WorkerTask>> } {
  return {
    lane,
    ...(sequenceOnly ? { kind: 'canvas_node' as const, 'payload.modelId': 'ffmpeg:sequence' }
      : lane === 'cpu' && pool ? pools[pool] : {}),
    $expr: { $lt: ['$attempts', '$maxAttempts'] },
    $or: [
      { status: 'pending', nextAttemptAt: { $lte: now } },
      { status: 'in_progress', lockedUntil: { $lte: now } },
    ],
  };
}

export async function claimNextWorkerTask(input: {
  lane: WorkerTaskLane;
  workerId: string;
  leaseMs?: number;
  sequenceOnly?: boolean;
  pool?: CpuPool;
}): Promise<WorkerTask | null> {
  await ensureWorkerTaskIndexes();
  const col = await workerTasksCollection();
  const now = new Date();
  const leaseMs = input.leaseMs ?? (input.lane === 'gpu' ? WORKER_GPU_LEASE_MS : WORKER_DEFAULT_LEASE_MS);
  return col.findOneAndUpdate(
    buildWorkerTaskClaimFilter(input.lane, now, input.sequenceOnly, input.pool),
    {
      $set: {
        status: 'in_progress', workerId: input.workerId, lockedUntil: new Date(now.getTime() + leaseMs),
        heartbeatAt: now, startedAt: now, updatedAt: now,
      },
      $inc: { attempts: 1 },
    },
    { sort: { nextAttemptAt: 1, createdAt: 1 }, returnDocument: 'after' },
  );
}

type Owner = { taskId: string | ObjectId; workerId: string };

// Evaluate expiry at write time, even when the client was stalled waiting for Mongo.
function liveLease(input: Owner): Filter<WorkerTask> {
  return {
    _id: new ObjectId(input.taskId), status: 'in_progress', workerId: input.workerId,
    $expr: { $gt: ['$lockedUntil', '$$NOW'] },
  };
}

export async function updateWorkerTaskProgress(input: Owner & {
  progress?: number; stage?: string; leaseMs?: number;
}): Promise<boolean> {
  const col = await workerTasksCollection();
  const now = new Date();
  const res = await col.updateOne(liveLease(input), {
    $max: { lockedUntil: new Date(now.getTime() + (input.leaseMs ?? WORKER_DEFAULT_LEASE_MS)) },
    $set: {
      heartbeatAt: now, updatedAt: now,
      ...(typeof input.progress === 'number' ? { progress: Math.max(0, Math.min(100, Math.round(input.progress))) } : {}),
      ...(input.stage ? { stage: input.stage } : {}),
    },
  });
  return res.matchedCount === 1;
}

// Polling an asynchronous provider does not consume a retry.
export async function requeueWorkerTaskForPoll(input: Owner & {
  delayMs: number; progress?: number; stage?: string; lane?: WorkerTaskLane;
}): Promise<boolean> {
  const col = await workerTasksCollection();
  const now = new Date();
  const res = await col.updateOne(liveLease(input), {
    $set: {
      status: 'pending', nextAttemptAt: new Date(now.getTime() + Math.max(1_000, input.delayMs)),
      heartbeatAt: now, updatedAt: now,
      ...(input.lane ? { lane: input.lane } : {}),
      ...(typeof input.progress === 'number' ? { progress: Math.max(0, Math.min(99, Math.round(input.progress))) } : {}),
      ...(input.stage ? { stage: input.stage } : {}),
    },
    $inc: { attempts: -1 }, $unset: { lockedUntil: '' },
  });
  return res.matchedCount === 1;
}

export async function completeWorkerTask(input: Owner & { outputUrl?: string; stage?: string }): Promise<boolean> {
  const col = await workerTasksCollection();
  const now = new Date();
  const res = await col.updateOne(liveLease(input), {
    $set: {
      status: 'completed', progress: 100, completedAt: now, heartbeatAt: now, updatedAt: now,
      ...(input.outputUrl ? { outputUrl: input.outputUrl } : {}),
      ...(input.stage ? { stage: input.stage } : {}),
    },
    $unset: { lockedUntil: '', error: '' },
  });
  return res.matchedCount === 1;
}

export async function failOrRetryWorkerTask(input: Owner & {
  error: string; permanent?: boolean;
}): Promise<'retried' | 'failed' | 'lost'> {
  const col = await workerTasksCollection();
  const lease = liveLease(input);
  const current = await col.findOne(lease);
  if (!current) return 'lost';
  const now = new Date();
  const retry = !input.permanent && current.attempts < current.maxAttempts;
  const res = await col.updateOne({ ...lease, startedAt: current.startedAt, attempts: current.attempts }, {
    $set: {
      error: input.error, updatedAt: now,
      ...(retry ? { status: 'pending' as const, nextAttemptAt: new Date(now.getTime() + computeWorkerRetryBackoffMs(current.attempts)) }
        : { status: 'failed' as const, completedAt: now }),
    },
    $unset: { lockedUntil: '' },
  });
  if (!res.matchedCount) return 'lost';
  return retry ? 'retried' : 'failed';
}
