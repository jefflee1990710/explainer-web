import { ObjectId } from "mongodb";
import { setTimeout as delay } from 'node:timers/promises';
import type { CpuPool } from '@/service/worker/task-queue';
import { recordCpuHeartbeat } from '@/service/worker/cpu-health';
import type { WorkerTask, WorkerTaskLane } from "@/model/worker-task";
import { executeWorkerTask, processClaimedWorkerTask } from "@/service/worker/task-executor";
import {
  claimNextWorkerTask,
  syncPendingDomainJobsToWorkerQueue,
  updateWorkerTaskProgress,
} from "@/service/worker/task-queue";
import type { WorkerApiClient } from "./api-client";
import { cleanupComfyLocalJobFiles, cleanupStaleComfyFiles } from "./comfy-local";

async function sleep(ms: number, signal?: AbortSignal) {
  // The timer removes its abort listener even after an ordinary idle timeout.
  await delay(ms, undefined, { signal }).catch(error => {
    if (!signal?.aborted) throw error;
  });
}

export function boundedConcurrency(value: number | undefined, fallback: number) {
  return value !== undefined && Number.isFinite(value) ? Math.min(64, Math.max(1, Math.floor(value))) : fallback;
}

export type CpuCapacities = Record<CpuPool, number>;

// Retain the old total unless the operator explicitly opts into independent pool sizes.
export function cpuSlots(total: number, capacities?: Partial<CpuCapacities>): CpuPool[][] {
  const count = boundedConcurrency(total, 6);
  if (!capacities && count === 1) return [['ffmpeg', 'api', 'workflow']];
  if (!capacities && count === 2) return [['ffmpeg'], ['api', 'workflow']];
  const slots: CpuPool[][] = [];
  for (const pool of ['ffmpeg', 'api', 'workflow'] as const) {
    const size = boundedConcurrency(capacities?.[pool], pool === 'api' ? Math.max(1, count - 2) : 1);
    for (let i = 0; i < size; i++) slots.push([pool]);
  }
  return slots;
}

// The existing workerId field fences late writes, even after the same process reclaims the task.
export function claimOwner(workerId: string) {
  return `${workerId.slice(0, 97)}#lease:${new ObjectId().toHexString()}`;
}

export async function claimAndExecuteTask(input: {
  lane: WorkerTaskLane;
  workerId: string;
  apiClient?: WorkerApiClient;
  apiClientForOwner?: (owner: string) => WorkerApiClient;
  pool?: CpuPool;
}): Promise<boolean> {
  const { lane, workerId } = input;
  const owner = claimOwner(workerId);
  // The HTTP broker only filters by lane, not by model.
  const sequenceOnly = process.env.WORKER_SEQUENCE_ONLY === '1';
  const apiClient = sequenceOnly ? undefined : input.apiClientForOwner?.(owner) ?? input.apiClient;

  // Prefer HTTP API claim when `apiClient` is provided, falling back to direct MongoDB claim.
  let task: WorkerTask | null = null;
  let claimedViaApi = false;
  if (apiClient) {
    const pub = await apiClient.claimTask(lane).catch(() => null);
    if (pub) {
      claimedViaApi = true;
      task = {
        _id: new ObjectId(pub.id),
        kind: pub.kind,
        lane: pub.lane,
        status: pub.status,
        targetId: pub.targetId,
        payload: pub.payload,
        progress: pub.progress,
        stage: pub.stage,
        workerId: pub.workerId,
        attempts: pub.attempts,
        maxAttempts: pub.maxAttempts,
        nextAttemptAt: new Date(pub.updatedAt),
        createdAt: new Date(pub.createdAt),
        updatedAt: new Date(pub.updatedAt),
      };
    }
  }
  if (!task) {
    task = await claimNextWorkerTask({ lane, workerId: owner, sequenceOnly, pool: input.pool });
  }
  if (!task) return false;

  const startMs = Date.now();
  console.log(
    `[worker:${workerId}] claimed ${lane.toUpperCase()} task ${task._id.toHexString()} (${task.kind} -> ${task.targetId})`,
  );

  // Periodic lease heartbeat every 45 seconds using the same transport that claimed the task.
  const heartbeatTimer = setInterval(() => {
    if (claimedViaApi && apiClient) {
      void apiClient.reportProgress(task!._id.toHexString()).catch(() => {});
    } else {
      void updateWorkerTaskProgress({
        taskId: task!._id,
        workerId: owner,
      }).catch(() => {});
    }
  }, 45_000);

  try {
    let outcome: Awaited<ReturnType<typeof executeWorkerTask>>;
    if (claimedViaApi && apiClient) {
      try {
        outcome = await executeWorkerTask(task, {
          onProgress: async (progress, stage) => {
            await apiClient.reportProgress(task!._id.toHexString(), progress, stage);
          },
        });
      } catch (error) {
        outcome = {
          outcome: "failed",
          error: error instanceof Error ? error.message : "Worker 執行失敗",
        };
      }
      await apiClient.completeTask(task._id.toHexString(), outcome).catch(() => {});
    } else {
      outcome = await processClaimedWorkerTask(task, owner);
    }
    if (
      lane === "gpu" &&
      (outcome.outcome === "completed" || outcome.outcome === "failed")
    ) {
      await cleanupComfyLocalJobFiles(task.targetId).catch(() => {});
    }
    const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(1);
    console.log(
      `[worker:${workerId}] finished ${lane.toUpperCase()} task ${task._id.toHexString()} (${task.kind}) -> ${outcome.outcome} in ${elapsedSec}s`,
    );
    return true;
  } finally {
    clearInterval(heartbeatTimer);
  }
}

export async function runTwoLaneWorkerLoop(options: {
  workerId: string;
  gpuConcurrency?: number;
  cpuConcurrency?: number;
  idleSleepMs?: number;
  signal?: AbortSignal;
  apiClient?: WorkerApiClient;
  apiClientForOwner?: (owner: string) => WorkerApiClient;
  cpuCapacities?: Partial<CpuCapacities>;
  claimAndRunOne?: (lane: WorkerTaskLane, slot: number, pool?: CpuPool) => Promise<boolean>;
}): Promise<void> {
  const sequenceOnly = process.env.WORKER_SEQUENCE_ONLY === '1';
  const cpuOnly = process.env.WORKER_CPU_ONLY === '1';
  const gpuConcurrency = sequenceOnly || cpuOnly ? 0 : boundedConcurrency(options.gpuConcurrency, 1);
  const cpuConcurrency = sequenceOnly ? 1 : boundedConcurrency(options.cpuConcurrency, 6);
  const idleSleepMs = options.idleSleepMs ?? 1_500;
  const { workerId, signal, apiClient } = options;

  const runner =
    options.claimAndRunOne ??
    ((lane: WorkerTaskLane, _slot: number, pool?: CpuPool) =>
      claimAndExecuteTask({ lane, workerId, apiClient, apiClientForOwner: options.apiClientForOwner, pool }));

  const startSlotLoop = async (lane: WorkerTaskLane, slot: number, pools?: CpuPool[]) => {
    let cursor = 0;
    while (!signal?.aborted) {
      try {
        // Small legacy workers share slots fairly, checking every eligible pool before sleeping.
        let worked = false;
        const size = pools?.length ?? 1;
        for (let i = 0; i < size && !signal?.aborted; i++) {
          const pool = pools?.[cursor];
          cursor = (cursor + 1) % size;
          worked = await runner(lane, slot, pool);
          if (worked) break;
        }
        if (!worked) {
          await sleep(idleSleepMs, signal);
        }
      } catch (error) {
        console.error(`[worker:${workerId}] ${lane}#${slot} loop error`, error);
        await sleep(Math.max(2_000, idleSleepMs), signal);
      }
    }
  };

  // Periodic background sweep of any orphaned domain jobs into `workerTasks` + stale ComfyUI files
  const sweepLoop = async () => {
    if (sequenceOnly || options.claimAndRunOne) return;
    while (!signal?.aborted) {
      try {
        await Promise.all([
          syncPendingDomainJobsToWorkerQueue(40),
          ...(cpuOnly ? [recordCpuHeartbeat()] : []),
          ...(cpuOnly ? [] : [cleanupStaleComfyFiles()]),
        ]);
      } catch (error) {
        console.error(`[worker:${workerId}] domain sweep error`, error);
      }
      await sleep(15_000, signal);
    }
  };

  const loops: Promise<void>[] = [sweepLoop()];
  for (let i = 0; i < gpuConcurrency; i += 1) {
    loops.push(startSlotLoop("gpu", i + 1));
  }
  const slots = sequenceOnly || apiClient || options.apiClientForOwner
    ? Array.from({ length: cpuConcurrency }, () => undefined)
    : cpuSlots(cpuConcurrency, options.cpuCapacities);
  slots.forEach((pools, i) => loops.push(startSlotLoop('cpu', i + 1, pools)));
  await Promise.allSettled(loops);
}
