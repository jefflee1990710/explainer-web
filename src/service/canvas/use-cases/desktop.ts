import { acceptedCanvasAgentImageUrl } from '@/service/canvas-agent/chat-images';
import { z } from 'zod';
import { canvasGroupSchema, canvasEdgeSchema, canvasNodeSchema, canvasViewportSchema, type CanvasProject } from '@/model/canvas';
import { validateEdgeConnection } from '../core/graph/ports';

import { findCanvasModel } from '../catalog/model-catalog';

const input = z.object({
  updatedAt: z.string().datetime(), viewport: canvasViewportSchema,
  nodes: z.array(canvasNodeSchema).max(1000), edges: z.array(canvasEdgeSchema).max(4000),
  groups: z.array(canvasGroupSchema).max(200).optional(),
});

// Desktop can append media/prompts and wires. Always take existing model data from the server.
export function desktopPatch(current: Pick<CanvasProject,'nodes'|'edges'>, body: unknown, user: string) {
  const patch = input.parse(body);
  const byId = new Map(current.nodes.map(node => [node.id,node]));
  const seen = new Set<string>();
  const nodes: CanvasProject["nodes"] = patch.nodes.map(node => {
    if (seen.has(node.id)) throw new Error('Duplicate node');
    seen.add(node.id);
    const old = byId.get(node.id);
    if (old) {
      byId.delete(node.id);
      if (old.type !== node.type) throw new Error('Changed node type');
      return { ...old, position: node.position, data: old.type === 'prompt'
        ? {...old.data, text: node.data.text ?? old.data.text} : old.data };
    }
    const {mediaUrl, mediaKind, fileName, text} = node.data;
    if (node.type === 'model') {
      const spec = findCanvasModel(node.data.modelId ?? '');
      if (!spec || spec.hiddenInSidebar || spec.available === false) throw new Error('Unknown model');
      const {presetId, prompt, aspectRatio, resolution, durationSeconds, negativePrompt, seed} = node.data;
      if (presetId && !spec.presets.includes(presetId)) throw new Error('Invalid preset');
      return {...node,data:{modelId:spec.id, presetId:presetId || spec.defaultPresetId, prompt, aspectRatio, resolution, durationSeconds, negativePrompt, seed}};
    }
    if (node.type === 'prompt') return {...node,data:{text}};
    if (node.type === 'media' && mediaKind && mediaUrl && acceptedCanvasAgentImageUrl(mediaUrl,user)) {
      return {...node,data:{mediaUrl,mediaKind,fileName}};
    }
    throw new Error('Unsupported node');
  });
  if (byId.size) throw new Error('Missing nodes');
  const edges = [...current.edges];
  const ids = new Set(edges.map(edge => edge.id));
  for (const edge of patch.edges) {
    if (ids.has(edge.id)) continue;
    const check = validateEdgeConnection(nodes,edges,edge);
    if (!check.valid) throw new Error(check.reason);
    ids.add(edge.id);
    edges.push(edge);
  }
  const groupIds = new Set<string>();
  for (const group of patch.groups ?? []) {
    if (groupIds.has(group.id) || group.memberIds.some(id=>!seen.has(id))) throw new Error('Invalid group');
    groupIds.add(group.id);
  }
  return {nodes, edges, groups:patch.groups, viewport:patch.viewport};
}
