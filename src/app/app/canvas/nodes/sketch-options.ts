import { canvasAspectRatioSchema, type CanvasNodeData, type CanvasResolution } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { modelRestrictions } from '@/service/canvas/core/model-restrictions';
import { styleTransferImageModels } from '@/service/canvas/core/style-transfer';

import { SKETCH_TO_IMAGE_MODEL_ID as SKETCH_ID } from '@/service/canvas/core/sketch-to-image';
export { SKETCH_ID };

// Reserve the first reference slot for the sketch itself.
export function sketchModels(catalog: readonly CanvasModelSpec[], extraImages: number) {
  return styleTransferImageModels(catalog).filter(model =>
    model.runtimeStatus !== 'unavailable' && model.inputs.some(port =>
      port.id === 'refImages' && (port.maxConnections ?? 1) > extraImages));
}

export function sketchResolutions(model: CanvasModelSpec) {
  if (!model.supportsResolution) return [];
  const { resolutions } = modelRestrictions(model);
  return (['1k', '2k', '4k'] as CanvasResolution[]).filter(r => !resolutions || resolutions.includes(r));
}

export function sketchRatios(model: CanvasModelSpec) {
  return model.supportsAspectRatio ? model.presets.filter(r => canvasAspectRatioSchema.safeParse(r).success) : [];
}

export function sketchModelPatch(model: CanvasModelSpec, data: CanvasNodeData): Partial<CanvasNodeData> {
  const sizes = sketchResolutions(model);
  const ratios = sketchRatios(model);
  const aspectRatio = ratios.find(r => r === data.aspectRatio) ?? ratios.find(r => r === '16:9') ?? ratios[0];
  return {
    toolParams: { ...data.toolParams, imageModelId: model.id },
    presetId: aspectRatio,
    aspectRatio: canvasAspectRatioSchema.safeParse(aspectRatio).data,
    resolution: sizes.find(r => r === data.resolution) ?? sizes.find(r => r === '2k') ?? sizes[0],
  };
}

export function sketchDefaults(catalog: readonly CanvasModelSpec[]): CanvasNodeData {
  const models = sketchModels(catalog, 1);
  const model = models.find(m => m.id === 'openrouter:bytedance-seed/seedream-5-5') ?? models[0] ?? sketchModels(catalog, 0)[0];
  const data: CanvasNodeData = { modelId: SKETCH_ID, status: 'idle', prompt: '', toolParams: { styleId: 'auto' } };
  return model ? { ...data, ...sketchModelPatch(model, data) } : data;
}
