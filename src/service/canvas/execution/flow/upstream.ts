import type { CanvasEdge, CanvasFlowRunState, CanvasNode } from "@/model/canvas";
import { flowWriteIds } from "@/service/canvas/core/active-flows";
import { isOutputStale } from "@/service/canvas/core/stale-outputs";
import { isExplainerPlannerNode } from "@/service/canvas/directors/explainer-planner";
import { isScroDirectorNode } from "@/service/canvas/directors/scro-director";

export function isBusyStatus(status: string | undefined): boolean {
  return status === "queued" || status === "running";
}

// An old preview is still visible on the card, but cannot supply media or text to a job.
export function needsOutput(node: CanvasNode): boolean {
  if (node.type !== "model" && node.type !== "character") return false;
  // Planner cards supply configuration, not jobs in the execution waves.
  if (isExplainerPlannerNode(node) || isScroDirectorNode(node)) return false;
  const { data } = node;
  if (isBusyStatus(data.status) || data.status === "failed" || isOutputStale(data)) return true;
  // A wiped preview can leave old generated text behind. Plain text outputs need no URL.
  return !data.outputUrl?.trim() && (Boolean(data.staleOutputUrl) || (node.type === "model" && !data.text?.trim()));
}

export function unavailableOutputIds(
  nodes: readonly CanvasNode[],
  running: readonly CanvasFlowRunState[],
): Set<string> {
  const unavailable = new Set(nodes.filter(needsOutput).map(node => node.id));
  // A scheduled rerun can still show "completed" until its worker claims the node.
  // Read-only waits, cached outputs and already settled branches do not count.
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
): string[] {
  const unavailable = unavailableOutputIds(nodes, running);
  const waiting = new Set<string>();
  for (const edge of edges) {
    if (edge.target === nodeId && unavailable.has(edge.source)) waiting.add(edge.source);
  }
  return [...waiting];
}
