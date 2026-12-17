import type { CanvasFlowRunDto } from '@/model/canvas-dto';

// Failed dependencies can be retried while their downstream nodes remain reserved.
export function reservedFlowNodes(runs: readonly CanvasFlowRunDto[]) {
  return new Set(runs.flatMap(run => (run.nodeIds ?? []).filter(id => !run.failedNodeIds.includes(id))));
}

// A group may stop only a run contained entirely within its frame.
export function groupRunState(members: readonly string[], runs: readonly CanvasFlowRunDto[], busy: ReadonlySet<string>) {
  const ids = new Set(members);
  const overlapping = runs.filter(run => !run.nodeIds?.length || run.nodeIds.some(id => ids.has(id)));
  const run = overlapping.length === 1 ? overlapping[0] : undefined;
  return {
    blocked: overlapping.length > 0 || members.some(id => busy.has(id)),
    run: run?.nodeIds?.length && run.nodeIds.every(id => ids.has(id)) ? run : undefined,
  };
}
