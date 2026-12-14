import type { CanvasModelSpec, CanvasModelCategory } from '@/model/canvas-model';
import { estimateCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';

// Each goal declares the input ports the user has material for.
export const goals = {
  image: ['image', '文字生圖', 'Text to image', ['prompt']],
  reference: ['image', '參考圖生圖', 'Reference to image', ['prompt', 'refImages']],
  video: ['video', '文字生影片', 'Text to video', ['prompt']],
  animate: ['video', '起始圖生影片', 'Animate a still', ['prompt', 'startImage']],
  avatar: ['video', '照片配音', 'Talking avatar', ['startImage', 'refAudio']],
  text: ['text', '撰寫文案', 'Write copy', ['prompt']],
  audio: ['audio', '文字轉語音', 'Text to speech', ['prompt']],
  editing: ['editing', '編輯圖片', 'Edit image', ['image', 'prompt']],
  segmentation: ['segmentation', '圖片去背', 'Cut out subject', ['image']],
  upscale: ['upscale', '放大圖片', 'Upscale image', ['image']],
} as const satisfies Record<string, readonly [CanvasModelCategory, string, string, readonly string[]]>;
export type Goal = keyof typeof goals;
export type CostOrder = 'default' | 'asc' | 'desc';

export function sidebarCost(model: CanvasModelSpec) {
  // A zero token hold is not a free run. Compare the same sample for every writer.
  try {
    const price = estimateCanvasModelCostUsd(model, model.category === 'text' ? { inputTokens: 1000, outputTokens: 1000 } : undefined);
    return Number.isFinite(price) && price > 0 ? price : undefined;
  } catch {
    return undefined;
  }
}

export function sortByCost(models: readonly CanvasModelSpec[], order: CostOrder) {
  if (order === 'default') return models;
  const prices = new Map(models.map(model => [model, sidebarCost(model)]));
  return [...models].sort((a, b) => {
    const x = prices.get(a), y = prices.get(b);
    if (x === undefined || y === undefined) return Number(x === undefined) - Number(y === undefined);
    return order === 'asc' ? x - y : y - x;
  });
}

export function unavailable(model: CanvasModelSpec) {
  return model.available === false || model.runtimeStatus === 'unavailable';
}

// Use controls as a proxy only. Stable sorting breaks ties with the lower estimate.
function controls(model: CanvasModelSpec) {
  return Number(!!model.supportsResolution) * 4 + Number(!!model.supportsAspectRatio) + model.inputs.length;
}

export function recommendModels(models: readonly CanvasModelSpec[], goal: Goal, preferredId?: string) {
  const [category, , , ports] = goals[goal];
  const allowed = new Set<string>(ports);
  const matches = models.filter(model => model.category === category && !model.hiddenInSidebar && !unavailable(model)
    && (goal !== 'avatar' || model.inputs.some(port => port.id === 'refAudio' && port.required))
    && ports.every(id => model.inputs.some(port => port.id === id && port.maxConnections > 0))
    && model.inputs.every(port => !port.required || allowed.has(port.id)));
  const candidates = sortByCost(matches, 'asc');
  const ready = candidates.filter(model => model.available && model.runtimeStatus !== 'busy' && model.runtimeStatus !== 'booting');
  const pool = ready.length ? ready : candidates;
  const draft = pool[0];
  const quality = [...pool].sort((a, b) => controls(b) - controls(a))[0];
  const preferred = pool.find(model => model.id === preferredId);
  return { candidates, draft, quality, auto: preferred ?? draft, preferred, uncertain: !ready.length };
}
