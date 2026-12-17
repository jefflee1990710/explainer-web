import type { EnqueueWorkerTaskInput } from './task-queue';

// Scheduling and crash recovery must address the same run, even on a shared canvas.
export function canvasFlowTask(targetId: EnqueueWorkerTaskInput['targetId'], flowRunId: string, clerkUserId: string) {
  return {
    kind: 'canvas_flow', targetId, lane: 'cpu', dedupeKey: `canvas_flow:${flowRunId}`,
    payload: { flowRunId, clerkUserId },
  } satisfies EnqueueWorkerTaskInput;
}
