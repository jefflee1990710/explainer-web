import type { CanvasEdge, CanvasNode } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { runPreview } from './workspace/run-preview';

export const backgrounds = [
  { label: '象牙白攝影棚', value: 'bone-white studio and soft side key' },
  { label: '暖色窗光', value: 'warm beige studio with soft window light' },
  { label: '淺灰攝影棚', value: 'light grey studio with diffused daylight' },
  { label: '城市街景', value: 'quiet city street with soft morning light' },
];

// The original four-pose pack hardcodes the set in the identity shot only.
export function poseBackground(node: CanvasNode, edges: CanvasEdge[]) {
  if (!node.data.prompt?.includes('{{model}}') || edges.filter(e => e.source === node.id && e.targetHandle === 'refImages').length !== 3) return;
  return backgrounds.find(b => node.data.prompt?.includes(b.value));
}

export function quickRunPlan(nodes: CanvasNode[], edges: CanvasEdge[], models: readonly CanvasModelSpec[]) {
  const sources = new Set(edges.map(e => e.source));
  const writers = new Set(edges.filter(e => e.targetHandle === 'prompt').map(e => e.source));
  const slots = nodes.filter(n => n.type === 'media' && sources.has(n.id));
  const settings = nodes.filter(n => n.type === 'settings' && sources.has(n.id) && n.data.settings);
  const outputs = nodes.filter(n => n.type === 'model' && !writers.has(n.id));
  const missing = slots.filter(n => !n.data.mediaUrl);
  // Only hide prompt writers visually. Price and submit the entire dependency graph.
  let quote = null;
  let regenerate = false;
  try {
    const reuse = runPreview(nodes, edges, models, 'reuse');
    regenerate = reuse.ids.length === 0;
    quote = regenerate ? runPreview(nodes, edges, models, 'all') : reuse;
  } catch { /* Invalid connections must be repaired in the full editor. */ }
  return { slots, settings, outputs, missing, quote, regenerate };
}
