import { canvasIssue, describeCanvasIssue } from '@/service/canvas/core/execution-issue';

// Formatting is also a safety boundary for legacy snapshots and client-side failures.
export function formatCanvasJobError(modelId: string | undefined, message: string | undefined, isZh: boolean, lastJobId?: string, lastCostUsd?: number) {
  return describeCanvasIssue(canvasIssue({ modelId, lastError: message, lastJobId, lastCostUsd }), isZh);
}
