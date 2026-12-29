import { findCanvasModel } from '../catalog/model-catalog';
import { estimateCanvasModelCostUsd } from '../catalog/pricing';
import { CANVAS_STARTER_TEMPLATES, instantiateCanvasTemplate, type CanvasStarterTemplateId } from './templates';

const trials = new Map<string, CanvasStarterTemplateId>([
  ['seedance', 'seedance'], ['avatar', 'heygen-avatar'], ['muse', 'first-video'], ['seedream', 'ai-images'],
]);

export function trialTemplate(value: string | string[] | undefined) {
  return typeof value === 'string' ? trials.get(value) : undefined;
}

// Only estimate the default graph; the actual avatar quote follows measured audio.
export function starterCost(id: CanvasStarterTemplateId) {
  const { nodes, edges } = instantiateCanvasTemplate(id, 'estimate');
  const total = nodes.reduce((sum, node) => {
    if (node.type !== 'model') return sum;
    const spec = findCanvasModel(node.data.modelId ?? '');
    if (!spec) throw new Error(`Unknown starter model: ${node.data.modelId}`);
    return sum + estimateCanvasModelCostUsd(spec, {
      resolution: node.data.resolution,
      durationSeconds: spec.id === 'openrouter:heygen/avatar-iv' ? 5 : node.data.durationSeconds,
      referenceImages: edges.filter(edge => edge.target === node.id && edge.targetHandle === 'refImages').length,
    });
  }, 0);
  return Number(total.toFixed(4));
}

export function affordableStarter(balance: number) {
  for (const id of ['first-video', 'ai-images'] as const) {
    const cost = starterCost(id);
    if (cost > 0 && cost <= balance) return { id, cost };
  }
}

export function dashboardStarters() {
  return CANVAS_STARTER_TEMPLATES.filter(item => ['first-video', 'instagram-reel', 'product-ad', 'heygen-avatar', 'ai-images'].includes(item.id))
    .map(item => ({ ...item, usd: starterCost(item.id) }));
}
