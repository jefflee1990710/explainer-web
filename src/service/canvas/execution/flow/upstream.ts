import { isDeepStrictEqual } from 'node:util';
import type { CanvasEdge, CanvasFlowRunState, CanvasNode } from '@/model/canvas';
import { flowWriteIds } from '@/service/canvas/core/active-flows';
import { needsOutput, upstreamRunState, type OutdatedInputs } from '@/service/canvas/core/upstream';
export { isBusyStatus, needsOutput } from '@/service/canvas/core/upstream';

// Observers and completed waves never reserve an upstream generation.
export function pendingWrites(run: CanvasFlowRunState) {
  const done = new Set([...run.waves.slice(0, run.waveIndex).flat(), ...(run.settledNodeIds ?? []), ...run.failedNodeIds]);
  return new Set(flowWriteIds(run).filter(id => !done.has(id)));
}

// A cached result is not stable until the writer has actually settled or skipped it.
export function scheduledWriters(running: readonly CanvasFlowRunState[]) {
  return new Set(running.flatMap(run => [...pendingWrites(run)]));
}

export function unavailableOutputIds(nodes: readonly CanvasNode[], running: readonly CanvasFlowRunState[]) {
  const unavailable = scheduledWriters(running);
  for (const node of nodes) if (needsOutput(node)) unavailable.add(node.id);
  return unavailable;
}

// Consent covers exactly the displayed set. It never overrides a writer or a missing input.
export function confirmedInputs(nodes: readonly CanvasNode[], edges: readonly CanvasEdge[], nodeId: string,
  reserved: ReadonlySet<string>, consent?: OutdatedInputs) {
  return consent?.length && isDeepStrictEqual(consent, upstreamRunState(nodes, edges, nodeId, reserved))
    ? consent : undefined;
}

export function busyUpstreamModelIds(
  nodes: readonly CanvasNode[], edges: readonly CanvasEdge[], nodeId: string,
  running: readonly CanvasFlowRunState[] = [],
): string[] {
  const unavailable = unavailableOutputIds(nodes, running);
  const known = new Set(nodes.map(node => node.id));
  const waiting = new Set<string>();
  for (const edge of edges) {
    if (edge.target === nodeId && (!known.has(edge.source) || unavailable.has(edge.source))) waiting.add(edge.source);
  }
  return [...waiting];
}
