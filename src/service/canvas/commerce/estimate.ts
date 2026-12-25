import type { CanvasNode } from '@/model/canvas';
import { findCanvasModel } from '../catalog/model-catalog';
import { estimateCanvasModelCostUsd } from '../catalog/pricing';
import { addUsd } from '@/service/billing/usd';

// Price the published snapshot, not the editor's unsaved settings. Text usage is separate.
export function commerceEstimate(nodes: CanvasNode[]) {
  let mediaUsd = 0, images = 0, videos = 0, texts = 0;
  for (const {type, data} of nodes) {
    if (type !== 'model') continue;
    const model = findCanvasModel(data.modelId ?? '');
    if (!model?.available || model.basePriceUsd === null) return null;
    if (model.category === 'text') { texts++; continue; }
    if (model.category === 'image' && model.provider === 'argolink') images++;
    else if (model.category === 'video') videos++;
    else return null;
    mediaUsd = addUsd(mediaUsd, estimateCanvasModelCostUsd(model, {
      resolution: data.resolution, durationSeconds: data.durationSeconds,
    }));
  }
  return { mediaUsd, images, videos, texts };
}
