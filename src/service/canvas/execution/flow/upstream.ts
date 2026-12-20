import type { CanvasEdge, CanvasFlowRunState, CanvasNode } from '@/model/canvas';
import { flowWriteIds } from '@/service/canvas/core/active-flows';
import { confirmedOutdated, needsOutput, type OutdatedInputs } from '@/service/canvas/core/upstream';
export { isBusyStatus, needsOutput } from '@/service/canvas/core/upstream';

// Observers and completed waves never reserve an upstream generation.
export function pendingWrites(run: CanvasFlowRunState) {
  const done = new Set([...run.waves.slice(0, run.waveIndex).flat(), ...(run.settledNodeIds ?? []), ...run.failedNodeIds]);
  return new Set(flowWriteIds(run).filter(id => !done.has(id)));
}

export function unavailableOutputIds(
  nodes: readonly CanvasNode[],
  running: readonly CanvasFlowRunState[],
  confirmed?: OutdatedInputs,
): Set<string> {
  const unavailable = new Set(nodes.filter(node => needsOutput(node) && !(confirmed && confirmedOutdated(node, confirmed))).map(node => node.id));
  // Scheduled reruns still block even when the visible preview was confirmed.
  for (const run of running) {
    const settled = new Set([...run.waves.slice(0, run.waveIndex).flat(), ...(run.settledNodeIds ?? [])]);
    const reruns = new Set([...(run.rerunNodeIds ?? []), ...(run.requestedNodeIds ?? [])]);
    for (const id of flowWriteIds(run)) {
      if (!settled.has(id) && (run.rerunAll || reruns.has(id))) unavailable.add(id);
    }
  }
  return unavailable;
}

export function busyUpstreamModelIds(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  nodeId: string,
  running: readonly CanvasFlowRunState[] = [],
  confirmed?: OutdatedInputs,
): string[] {
  const unavailable = unavailableOutputIds(nodes, running, confirmed);
  const waiting = new Set<string>();
  for (const edge of edges) {
    if (edge.target === nodeId && unavailable.has(edge.source)) waiting.add(edge.source);
  }
  return [...waiting];
}
