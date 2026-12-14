import type { CanvasEdge, CanvasNode } from '@/model/canvas';
import { SEQUENCE_MODEL_ID, type CanvasSequence } from '@/model/canvas-sequence';
import { isSequenceNode, readSequence, syncSequenceWithEdges } from '@/service/canvas/core/sequence';

// Copy only incoming wires. Downstream consumers still reference the original render.
export function copySequenceFormat(
  nodes: readonly CanvasNode[], edges: readonly CanvasEdge[], sourceId: string,
  aspect: CanvasSequence['aspectRatio'], id: string, edgeId: (oldId: string) => string,
) {
  const original = nodes.find(n => n.id === sourceId);
  if (!original || !isSequenceNode(original)) return null;
  const { versions, ...active } = readSequence(original.data.toolParams);
  const edit = active.aspectRatio === aspect ? active : versions?.find(v => v.aspectRatio === aspect);
  if (!edit) return null;

  // Sync before cloning so legacy refs without a source fingerprint also survive.
  const sequence = syncSequenceWithEdges(edit, sourceId, edges);
  const refs = new Map<string, string>();
  const inputs = edges.filter(e => e.target === sourceId).map(e => {
    const next = edgeId(e.id);
    refs.set(e.id, next);
    return { ...e, id: next, target: id };
  });
  const rekey = (ref: string) => refs.get(ref) ?? ref;
  for (const item of [...sequence.sources ?? [], ...sequence.tracks.video, ...sequence.tracks.audio, ...sequence.tracks.overlay]) {
    if (item.ref) item.ref = rekey(item.ref);
  }
  if (sequence.excludedVideoRefs) sequence.excludedVideoRefs = sequence.excludedVideoRefs.map(rekey);

  const position = { ...original.position, x: original.position.x + 460 };
  while (nodes.some(n => Math.abs(n.position.x - position.x) < 420 && Math.abs(n.position.y - position.y) < 540)) position.y += 560;
  const node: CanvasNode = { id, type: 'model', position, data: {
    modelId: SEQUENCE_MODEL_ID, presetId: 'sequence', status: 'idle', prompt: original.data.prompt,
    label: `${original.data.label || 'Sequence'} · ${aspect}`, toolParams: { sequence },
  } };
  return { node, edges: inputs };
}
