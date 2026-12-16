import { downstreamNodeIds } from '@/service/canvas/core/stale-outputs';
import type { CanvasAgentWorkingGraph } from './working-graph';

// Keep removed endpoints visible to validation, even when they had no cached preview to mark stale.
export function affectedModelNodes(g: CanvasAgentWorkingGraph) {
  const affected = new Set<string>();
  const oldEdges = new Map(g.initialEdges.map(e => [e.id, e]));
  for (const op of g.ops) {
    if (op.kind === 'add_node') affected.add(op.node.id);
    // Display changes must not trigger repairs of unrelated unfinished inputs.
    if (op.kind === 'update_node' && Object.keys(op.patch).some(k => k !== 'label' && k !== 'fileName')) affected.add(op.nodeId);
    if (op.kind === 'add_edge') {
      oldEdges.set(op.edge.id, op.edge);
      affected.add(op.edge.target);
    }
    if (op.kind === 'remove_edge') {
      const edge = oldEdges.get(op.edgeId);
      if (edge) affected.add(edge.target);
    }
    if (op.kind === 'remove_node') {
      for (const edge of oldEdges.values()) {
        if (edge.source === op.nodeId) affected.add(edge.target);
      }
    }
  }
  const reachable = new Set(downstreamNodeIds(g.edges, [...affected]));
  return g.nodes.filter(n => reachable.has(n.id) && n.type === 'model');
}
