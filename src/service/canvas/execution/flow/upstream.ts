import type { CanvasEdge, CanvasFlowRunState, CanvasNode } from '@/model/canvas';
import { flowWriteIds } from '@/service/canvas/core/active-flows';
import { needsOutput } from '@/service/canvas/core/upstream';
import { isOutputStale } from '@/service/canvas/core/stale-outputs';
export { isBusyStatus, needsOutput } from '@/service/canvas/core/upstream';

// Observers and completed waves never reserve an upstream generation.
export function pendingWrites(run: CanvasFlowRunState) {
  const done = new Set([...run.waves.slice(0, run.waveIndex).flat(), ...(run.settledNodeIds ?? []), ...run.failedNodeIds]);
  return new Set(flowWriteIds(run).filter(id => !done.has(id)));
}

export function unavailableOutputIds(
  nodes: readonly CanvasNode[],
  running: readonly CanvasFlowRunState[],
): Set<string> {
  const unavailable = new Set(nodes.filter(needsOutput).map(node => node.id));
  // A scheduled writer will replace its stale preview, unlike an idle input.
  const stale = new Set(nodes.filter(node => isOutputStale(node.data)).map(node => node.id));
  for (const run of running) {
    const settled = new Set([...run.waves.slice(0, run.waveIndex).flat(), ...(run.settledNodeIds ?? [])]);
    const reruns = new Set([...(run.rerunNodeIds ?? []), ...(run.requestedNodeIds ?? [])]);
    for (const id of flowWriteIds(run)) {
      if (!settled.has(id) && (run.rerunAll || reruns.has(id) || stale.has(id))) unavailable.add(id);
    }
  }
  return unavailable;
}

export function busyUpstreamModelIds(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  nodeId: string,
  running: readonly CanvasFlowRunState[] = [],
): string[] {
  const unavailable = unavailableOutputIds(nodes, running);
  const waiting = new Set<string>();
  for (const edge of edges) {
    if (edge.target === nodeId && unavailable.has(edge.source)) waiting.add(edge.source);
  }
  return [...waiting];
}
