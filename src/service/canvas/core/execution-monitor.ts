import type { CanvasNode, CanvasEdge } from '@/model/canvas';
import type { CanvasFlowRunDto } from '@/model/canvas-dto';
import { needsOutput, upstreamRunState, type OutdatedInputs } from './upstream';

type Blocker = { id: string; reason: 'outdated' | 'missing' | 'failed' | 'cycle' };
export type WaitInfo = { flowRunId: string; blockers: Blocker[]; outdatedInputs?: OutdatedInputs; canResolve: boolean };
export type WaitMap = ReadonlyMap<string, WaitInfo>;

// Settled nodes remain locked by the flow but their outputs are safe to read.
export function pendingFlowWriters(runs: readonly CanvasFlowRunDto[]) {
  const writers = new Map<string, CanvasFlowRunDto>();
  for (const run of runs) {
    if (run.status !== 'running') continue;
    for (const id of run.pendingNodeIds ?? run.nodeIds ?? []) if (!run.failedNodeIds.includes(id)) writers.set(id, run);
  }
  return writers;
}

// Trace only scheduled work. An idle, unscheduled input cannot fix itself.
export function executionWaits(nodes: readonly CanvasNode[], edges: readonly CanvasEdge[], runs: readonly CanvasFlowRunDto[]): WaitMap {
  const waits = new Map<string, WaitInfo>();
  const writers = pendingFlowWriters(runs);
  if (!writers.size) return waits;
  const byId = new Map(nodes.map(node => [node.id, node]));
  const incoming = new Map<string, CanvasEdge[]>();
  for (const edge of edges) {
    if (!writers.has(edge.target)) continue;
    const list = incoming.get(edge.target) ?? [];
    list.push(edge);
    incoming.set(edge.target, list);
  }
  const scheduled = new Set(writers.keys());
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const active = (node: CanvasNode) => node.data.status === 'running' || (node.data.status === 'queued' && !!node.data.lastJobId);
  function trace(id: string): Blocker[] {
    if (visiting.has(id)) return [{ id, reason: 'cycle' }];
    if (visited.has(id)) return waits.get(id)?.blockers ?? [];
    const run = writers.get(id);
    const target = byId.get(id);
    if (!run || !target || active(target)) return [];
    visiting.add(id);
    const roots = new Map<string, Blocker>();
    const wires = incoming.get(id) ?? [];
    // Consent is scoped to one consumer and the exact set of old previews.
    const versions = upstreamRunState(nodes, wires, id, scheduled);
    const approved = run.outdatedApprovals?.find(entry => entry.nodeId === id)?.inputs;
    const confirmed = approved && versions && approved.length === versions.length &&
      versions.every((v, i) => approved[i].id === v.id && approved[i].outputUrl === v.outputUrl);
    let waiting = false;
    for (const { source } of wires) {
      const parent = byId.get(source);
      if (!scheduled.has(source) && parent && !needsOutput(parent)) continue;
      if (versions?.some(v => v.id === source)) {
        if (confirmed) continue;
        roots.set(source, { id: source, reason: 'outdated' });
        waiting = true;
        continue;
      }
      waiting = true;
      if (parent && active(parent)) continue;
      if (!versions && !scheduled.has(source) && parent?.data.status !== 'failed' && parent?.data.outputUrl &&
          parent.data.staleOutputUrl === parent.data.outputUrl) continue;
      if (parent && scheduled.has(source)) {
        for (const root of trace(source)) roots.set(root.id, root);
      } else {
        const reason = parent?.data.status === 'failed' ? 'failed' : 'missing';
        roots.set(source, { id: source, reason });
      }
    }
    visiting.delete(id);
    visited.add(id);
    if (!waiting) return [];
    const blockers = [...roots.values()];
    const canResolve = !!run.canResolveWait && target.type === 'model';
    waits.set(id, { flowRunId: run.flowRunId, blockers, canResolve,
      ...(canResolve && versions?.length && !confirmed ? { outdatedInputs: versions } : {}) });
    return blockers;
  }
  for (const id of writers.keys()) trace(id);
  return waits;
}
