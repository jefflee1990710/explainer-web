import type { CanvasFlowRunState, CanvasProject } from '@/model/canvas';

type FlowState = Pick<CanvasProject, 'activeFlowRun' | 'parallelFlowRuns'>;

export function runningFlows(project: FlowState): CanvasFlowRunState[] {
  return [project.activeFlowRun, ...Object.values(project.parallelFlowRuns ?? {})]
    .filter((run): run is CanvasFlowRunState => run?.status === 'running' && !run.aborted);
}

// When the last group settles, report its outcome instead of an older primary result.
export function currentFlow(project: FlowState, running: CanvasFlowRunState[]) {
  if (running.length) return running[0];
  let latest = project.activeFlowRun;
  for (const run of Object.values(project.parallelFlowRuns ?? {})) {
    if (!latest || run.updatedAt > latest.updatedAt) latest = run;
  }
  return latest;
}

// Only generated IDs can become MongoDB field names. Legacy runs keep their original path.
export function flowPath(flowRunId: string): string {
  if (!flowRunId.startsWith('parallel-')) return 'activeFlowRun';
  if (!/^parallel-[a-zA-Z0-9-]{1,64}$/.test(flowRunId)) throw new Error('Invalid flow ID');
  return `parallelFlowRuns.${flowRunId}`;
}

export function findFlow(project: FlowState, flowRunId: string): CanvasFlowRunState | undefined {
  if (project.activeFlowRun?.flowRunId === flowRunId) return project.activeFlowRun;
  const run = project.parallelFlowRuns?.[flowRunId];
  return run?.flowRunId === flowRunId ? run : undefined;
}

// External inputs are observed, never reserved for paid execution by this flow.
export function flowWriteIds(run: Pick<CanvasFlowRunState, 'waves' | 'requestedNodeIds' | 'waitForNodeIds'>): string[] {
  const ids = new Set(run.waves.flat());
  for (const id of run.waitForNodeIds ?? []) ids.delete(id);
  for (const id of run.requestedNodeIds ?? []) ids.add(id);
  return [...ids];
}
