import type { CanvasEdge, CanvasNode } from '@/model/canvas';
import { findCanvasModel, STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { extractMediaUrl, validateEdgeConnection } from '@/service/canvas/core/graph';
import { nodeRestrictionIssues } from '@/service/canvas/core/model-restrictions';

// Return only new wires. Never choose between competing sources or image roles.
export function suggestInputConnections(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  targetId: string,
  catalog: readonly import('@/model/canvas-model').CanvasModelSpec[] = STATIC_CANVAS_MODELS,
): CanvasEdge[] {
  const target = nodes.find(node => node.id === targetId);
  if (target?.type !== 'model' || !target.data.modelId) return [];
  const spec = findCanvasModel(target.data.modelId, catalog);
  if (!spec || spec.available === false || spec.runtimeStatus === 'unavailable') return [];

  const incoming = edges.filter(edge => edge.target === targetId);
  const suggestions: CanvasEdge[] = [];
  function suggest(targetHandle: string, accepts: (source: CanvasNode) => boolean) {
    if (incoming.some(edge => edge.targetHandle === targetHandle)) return;
    const current = [...edges, ...suggestions];
    let match: CanvasEdge | undefined;
    for (const node of nodes) {
      if (!accepts(node) || incoming.some(edge => edge.source === node.id)) continue;
      const base = `suggest-${node.id}-${targetId}-${targetHandle}`;
      const edge = { id: base, source: node.id, sourceHandle: 'output', target: targetId, targetHandle };
      if (!validateEdgeConnection(nodes, current, edge, catalog).valid) continue;
      if (match) return;
      for (let i = 1; current.some(existing => existing.id === edge.id); i++) edge.id = `${base}-${i}`;
      match = edge;
    }
    if (match) suggestions.push(match);
  }

  if (spec.inputs.some(port => port.id === 'prompt' && port.type === 'text') &&
      !target.data.prompt?.trim() && target.data.toolParams?.promptEdited !== true) {
    suggest('prompt', node => node.type === 'prompt' && Boolean(node.data.text?.trim()));
  }

  // Seedream has a single optional reference role. Frames, depth and outfits are not interchangeable.
  const images = spec.inputs.filter(port => port.type === 'image');
  const required = images.filter(port => port.required);
  const image = required.length === 1 ? required[0] : images.length === 1 && images[0].id === 'refImages' ? images[0] : undefined;
  if (image && image.id !== 'depthMap') {
    suggest(image.id, node => node.type === 'media' && node.data.mediaKind === 'image' && Boolean(extractMediaUrl(node)));
  }

  if (!suggestions.length || nodeRestrictionIssues(target, [...edges, ...suggestions], spec, catalog, false).length) return [];
  return suggestions;
}
