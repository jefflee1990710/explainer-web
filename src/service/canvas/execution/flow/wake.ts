import type { CanvasProject } from '@/model/canvas';
import { runningFlows } from '@/service/canvas/core/active-flows';
import { pendingWrites } from './upstream';
import { wakeCanvasFlowWorkerTask } from '@/service/worker/task-queue';

type Wake = (input: { canvasId: string; flowRunId: string; clerkUserId: string }) => Promise<void> | void;

// Call after publication, rewiring or wait changes. Wake existing tasks only, never create jobs.
export async function wakeCanvasFlowsForUpstreamChange(
  project: Pick<CanvasProject, '_id' | 'clerkUserId' | 'edges' | 'activeFlowRun' | 'parallelFlowRuns'>,
  changedNodeIds: readonly string[], wake: Wake = wakeCanvasFlowWorkerTask,
) {
  const changed = new Set(changedNodeIds);
  const affected = new Set(changed);
  for (const edge of project.edges) if (changed.has(edge.source)) affected.add(edge.target);
  await Promise.all(runningFlows(project).map(async run => {
    if (![...pendingWrites(run)].some(id => affected.has(id)) && !run.waitForNodeIds?.some(id => changed.has(id))) return;
    await wake({ canvasId: project._id.toHexString(), flowRunId: run.flowRunId, clerkUserId: run.runnerUserId ?? project.clerkUserId });
  }));
}
