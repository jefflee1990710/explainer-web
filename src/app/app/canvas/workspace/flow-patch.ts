import type { CanvasNode, CanvasNodeData } from '@/model/canvas';
import { mergeFlowPollNodeData } from '@/service/canvas/core/stale-outputs';

// Preserve the list and untouched entries on repeated snapshots.
function patchList<T>(items: T[], update: (item: T) => T): T[] {
  let next = items;
  items.forEach((item, i) => {
    const patched = update(item);
    if (patched === item) return;
    if (next === items) next = items.slice();
    next[i] = patched;
  });
  return next;
}

export function flowPatch(snapshot: readonly Pick<CanvasNode, 'id' | 'data' | 'type'>[]) {
  const byId = new Map(snapshot.map(node => [node.id, node]));
  return {
    nodes<T extends {id: string; data: CanvasNodeData}>(nodes: T[]) {
      return patchList(nodes, node => {
        const server = byId.get(node.id);
        if (!server) return node;
        const data = mergeFlowPollNodeData(node.data, server.data);
        if (data === node.data) return node;
        // A fresh text file carries new copy. Later polls must preserve local edits.
        if (server.data.status === 'completed' && server.data.outputKind === 'text' &&
            server.data.outputUrl && server.data.outputUrl !== node.data.outputUrl && server.data.text !== undefined) {
          return { ...node, data: { ...data, text: server.data.text } };
        }
        // Metadata is deserialized on every poll, even when its values are identical.
        const changed = (Object.keys(data) as (keyof CanvasNodeData)[]).some(key =>
          data[key] !== node.data[key] && ((key !== 'outputMeta' && key !== 'motionArtwork') || JSON.stringify(data[key]) !== JSON.stringify(node.data[key])));
        return changed || data.staleOutputUrl !== node.data.staleOutputUrl ? {...node, data} : node;
      });
    },
    edges<T extends {target: string; animated?: boolean}>(edges: T[]) {
      return patchList(edges, edge => {
        const target = byId.get(edge.target);
        const animated = target?.type === 'model' && (target.data.status === 'queued' || target.data.status === 'running');
        return Boolean(edge.animated) === animated ? edge : {...edge, animated};
      });
    },
  };
}
