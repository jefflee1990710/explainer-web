import { MongoServerError, type Filter, type ObjectId } from 'mongodb';
import { workerTasksCollection } from '@/dao';
import type { WorkerTask, WorkerTaskKind, WorkerTaskLane } from '@/model/worker-task';

export const WORKER_DEFAULT_MAX_ATTEMPTS = 5;
let indexesReady: Promise<void> | undefined;

export function ensureWorkerTaskIndexes() {
  indexesReady ??= (async () => {
    const col = await workerTasksCollection();
    // Never silently downgrade to check-then-insert if a unique index cannot be built.
    await col.createIndex({ activeKey: 1 }, {
      name: 'unique_active_worker_task', unique: true,
      partialFilterExpression: { activeKey: { $type: 'string' }, status: { $in: ['pending', 'in_progress'] } },
    });
    // Keep the old flow constraint during rolling upgrades.
    await col.createIndex({ targetId: 1, dedupeKey: 1 }, {
      unique: true, name: 'unique_active_canvas_flow',
      partialFilterExpression: { kind: 'canvas_flow', flowQueueVersion: 1, status: { $in: ['pending', 'in_progress'] } },
    });
    await col.createIndex({ lane: 1, status: 1, nextAttemptAt: 1, createdAt: 1 });
    await col.createIndex({ lane: 1, status: 1, lockedUntil: 1 });
    await col.createIndex({ dedupeKey: 1, status: 1 });
    await col.createIndex({ targetId: 1, kind: 1 });
    await col.createIndex({ workerId: 1, heartbeatAt: -1 });
    await col.createIndex({ completedAt: -1, _id: -1 });
  })().catch(error => {
    indexesReady = undefined;
    throw error;
  });
  return indexesReady;
}

export function shouldUseWorkerQueueOnly(env: Record<string, string | undefined> = process.env) {
  const raw = env.WORKER_QUEUE_ENABLED?.trim().toLowerCase();
  return raw === 'true' || raw === '1';
}

export function sequenceWorkerOnly(modelId: string, env: Record<string, string | undefined> = process.env) {
  return modelId === 'ffmpeg:sequence' && (env.VERCEL === '1' || env.NODE_ENV === 'production' || shouldUseWorkerQueueOnly(env));
}

export function inferWorkerTaskLane(kind: WorkerTaskKind, hints?: {
  generationKind?: string;
  useComfy?: boolean;
}): WorkerTaskLane {
  if (kind === 'jutsu_swap' || kind === 'teleport') return 'gpu';
  if ((kind === 'generation_submit' || kind === 'generation_refresh') &&
    hints?.generationKind === 'video' && hints.useComfy) return 'gpu';
  return 'cpu';
}

export type EnqueueWorkerTaskInput = {
  kind: WorkerTaskKind;
  targetId: string | ObjectId;
  lane?: WorkerTaskLane;
  dedupeKey?: string;
  payload?: Record<string, unknown>;
  maxAttempts?: number;
  nextAttemptAt?: Date;
  generationKind?: string;
  useComfy?: boolean;
};

// Both scheduling and recovery must supply the model before any CPU pool can claim it.
export function canvasNodeTask(targetId: string | ObjectId, modelId: string) {
  return {
    kind: 'canvas_node', targetId, lane: 'cpu', payload: { modelId },
    ...(sequenceWorkerOnly(modelId) ? { maxAttempts: 1 } : {}),
  } satisfies EnqueueWorkerTaskInput;
}

export async function enqueueWorkerTask(input: EnqueueWorkerTaskInput): Promise<ObjectId> {
  await ensureWorkerTaskIndexes();
  const col = await workerTasksCollection();
  const now = new Date();
  const targetId = String(input.targetId);
  const flow = input.kind === 'canvas_flow';
  const flowRunId = input.payload?.flowRunId;
  if (flow && (typeof flowRunId !== 'string' || !flowRunId)) throw new Error('Missing canvas flow ID');
  const dedupeKey = flow ? `canvas_flow:${flowRunId}` : input.dedupeKey ?? `${input.kind}:${targetId}`;
  const active: Filter<WorkerTask> = {
    dedupeKey, status: { $in: ['pending', 'in_progress'] },
    ...(flow ? { kind: input.kind, targetId } : {}),
  };
  const doc: Omit<WorkerTask, '_id'> = {
    kind: input.kind, lane: input.lane ?? inferWorkerTaskLane(input.kind, input),
    status: 'pending', targetId, dedupeKey,
    activeKey: JSON.stringify(flow ? [dedupeKey, targetId] : [dedupeKey]),
    ...(flow ? { flowQueueVersion: 1 } : {}),
    ...(input.payload ? { payload: input.payload } : {}),
    progress: 0, attempts: 0, maxAttempts: input.maxAttempts ?? WORKER_DEFAULT_MAX_ATTEMPTS,
    nextAttemptAt: input.nextAttemptAt ?? now, createdAt: now, updatedAt: now,
  };
  // Match unversioned rows too. A repeated sweep must not touch payload, poll delay or retry backoff.
  for (let attempt = 0; ; attempt++) {
    const existing = await col.findOne(active, { projection: { _id: 1, status: 1, attempts: 1, maxAttempts: 1, lockedUntil: 1 } });
    if (existing) {
      // A crashed final attempt would hold the unique key forever. Only recover
      // Canvas jobs whose dispatch or render lease independently fences retries.
      if (input.kind !== 'canvas_node' || existing.status !== 'in_progress' ||
          existing.attempts < existing.maxAttempts || !existing.lockedUntil || existing.lockedUntil > now) return existing._id;
      const expired = await col.updateOne({ _id: existing._id, status: 'in_progress',
        lockedUntil: existing.lockedUntil, $expr: { $lte: ['$lockedUntil', '$$NOW'] } },
        { $set: { status: 'failed', error: 'Worker lease expired', completedAt: now, updatedAt: now } });
      if (!expired.modifiedCount) return existing._id;
    }
    try {
      return (await col.insertOne(doc)).insertedId;
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 11000) || attempt >= 2) throw error;
      // Re-read the winner, or retry insertion if it has already completed.
    }
  }
}

// Only a real upstream event can expedite a parked flow. Never wake a retry or create a task.
export async function wakeCanvasFlowWorkerTask(input: {
  canvasId: string; flowRunId: string; clerkUserId: string;
}): Promise<void> {
  const col = await workerTasksCollection();
  await col.updateOne({
    kind: 'canvas_flow', targetId: input.canvasId, dedupeKey: `canvas_flow:${input.flowRunId}`,
    status: 'pending', attempts: 0, 'payload.clerkUserId': input.clerkUserId,
  }, { $min: { nextAttemptAt: new Date() } });
}

export async function enqueueWorkerTasks(inputs: EnqueueWorkerTaskInput[]): Promise<ObjectId[]> {
  const ids: ObjectId[] = [];
  for (const item of inputs) ids.push(await enqueueWorkerTask(item));
  return ids;
}
