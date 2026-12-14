import type { CanvasAgentGraph } from '@/model/canvas-agent';
import type { CanvasNode } from '@/model/canvas';
import { graphDelta } from '@/service/canvas-agent/reconcile';

// Only the before/after images of changed records are required for three-way merge.
export function savePair(before: CanvasAgentGraph, after: CanvasAgentGraph): [CanvasAgentGraph,CanvasAgentGraph] {
  const delta = graphDelta(before,after);
  function side(key: 'before'|'after') {
    return {
      nodes: delta.nodes.flatMap(row=>row[key] ?? []),
      groups: delta.groups.flatMap(row=>row[key] ?? []),
      // A reordered input list needs all wire IDs, including unchanged neighbors.
      edges: delta.edgeOrder ? (key==='before'?before:after).edges : delta.edges.flatMap(row=>row[key] ?? []),
    };
  }
  return [side('before'),side('after')];
}

export function sameInputs(a: CanvasNode[], b: CanvasNode[]) {
  return a.length===b.length && a.every((n,i)=>n.id===b[i].id && n.type===b[i].type && n.data===b[i].data);
}
