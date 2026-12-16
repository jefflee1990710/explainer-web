import { z } from 'zod';
import type { CanvasNode } from '@/model/canvas';
import type { CanvasAgentWorkingGraph } from './working-graph';

export const nodeLabelSchema = z.string().optional().describe('Short, specific display name in the chat language describing subject and purpose.');

const generic = /^(?:untitled|node|model|prompt|text|image|video|audio|media|character|settings|sequence|新節點|未命名|提示詞|圖片|影片|音訊)(?:[ #_-]*\d+)?$/i;
function short(value?: string) {
  const clean = value?.replace(/\s+/g, ' ').trim() ?? '';
  return Array.from(clean).slice(0, 60).join('');
}

// Keep generated labels stable for both the working graph and replayed add_node ops.
export function nodeLabel(g: CanvasAgentWorkingGraph, node: CanvasNode) {
  const { data, type } = node;
  const spec = g.catalog.find(model => model.id === data.modelId);
  const label = short(data.label);
  const role = spec?.name || { prompt: 'Brief', media: 'Reference', character: 'Character reference', settings: 'Project settings', model: 'Output' }[type];
  const peers = g.nodes.filter(n => n.type === type && n.data.modelId === data.modelId);
  const index = peers.findIndex(n => n.id === node.id);
  const fallback = `${role} ${(index < 0 ? peers.length : index) + 1}`;
  if (label && !generic.test(label) && label !== data.modelId && label !== spec?.name && label !== fallback) return label;
  // Connections may be added after the model card. Use the completed wiring on replay.
  const sourceId = g.edges.find(edge => edge.target === node.id)?.source;
  const source = sourceId && g.nodes.find(n => n.id === sourceId)?.data;
  const subject = short(data.fileName) || short(data.text) || short(data.prompt) ||
    (source && (short(source.text) || short(source.label) || short(source.fileName)));
  return short(subject ? `${role} · ${subject}` : fallback);
}

// Legacy group and sequence helpers can insert nodes without going through addNode.
export function nameAddedNodes(g: CanvasAgentWorkingGraph) {
  for (const op of g.ops) {
    if (op.kind !== 'add_node') continue;
    const node = g.nodes.find(n => n.id === op.node.id) ?? op.node;
    const label = nodeLabel(g, node);
    node.data.label = label;
    op.node.data.label = label;
  }
}
