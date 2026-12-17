import type { CanvasEdge, CanvasNode } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { copyCanvasNode } from './copy-node';

export const variationCounts = [2, 3, 4] as const;

export function canVaryVideo(node: CanvasNode | undefined, models: readonly CanvasModelSpec[]) {
  if (node?.type !== 'model' || node.data.mediaUpload || ['running', 'queued'].includes(node.data.status ?? '')) return false;
  const model = models.find(spec => spec.id === node.data.modelId);
  return model?.category === 'video' && model.output.type === 'video' && model.available !== false && model.runtimeStatus !== 'unavailable';
}

// Stage only new targets. Existing consumers must keep reading the original output.
export function stageVideoVariations(nodes: CanvasNode[], edges: CanvasEdge[], models: CanvasModelSpec[], sourceId: string, count: number) {
  const source = nodes.find(n => n.id === sourceId);
  if (!source || !canVaryVideo(source, models) || !variationCounts.some(n => n === count)) return null;
  const inputs = edges.filter(edge => edge.target === sourceId);
  const label = source.data.label || models.find(m => m.id === source.data.modelId)?.name;
  const copies: CanvasNode[] = [];
  const wires: CanvasEdge[] = [];
  let x = source.position.x;
  const y = source.position.y;
  for (let i = 1; i <= count; i++) {
    const copy = copyCanvasNode(source, crypto.randomUUID());
    do { x += 480; } while (nodes.some(n => Math.abs(n.position.x - x) < 460 && Math.abs(n.position.y - y) < 700));
    copy.position = { x, y };
    copy.data.label = `${label} · V${i}`;
    copy.data.status = 'idle';
    for (const field of ['seed', 'outputUrl', 'outputKind', 'outputMeta', 'outputClearedAt', 'staleOutputUrl'] as const) delete copy.data[field];
    copies.push(copy);
    for (const edge of inputs) wires.push({ ...edge, id: crypto.randomUUID(), target: copy.id });
  }
  return { sourceId, nodes: copies, edges: wires, original: JSON.stringify([source, inputs]) };
}

export type VideoVariations = NonNullable<ReturnType<typeof stageVideoVariations>>;

// Flow submission reads these refs synchronously before React renders the additions.
export function appendVariationGraph<N, E>(nodes: { current: N[] }, edges: { current: E[] }, copies: N[], wires: E[]) {
  nodes.current = [...nodes.current, ...copies];
  edges.current = [...edges.current, ...wires];
  return { nodes: nodes.current, edges: edges.current };
}

// Reject stale approvals after edits, rewiring or a source deletion.
export function variationScopeMatches(batch: VideoVariations, nodes: CanvasNode[], edges: CanvasEdge[], ids: string[]) {
  const source = nodes.find(n => n.id === batch.sourceId);
  return ids.length === batch.nodes.length && batch.nodes.every(n => ids.includes(n.id)) &&
    JSON.stringify([source, edges.filter(edge => edge.target === batch.sourceId)]) === batch.original;
}
