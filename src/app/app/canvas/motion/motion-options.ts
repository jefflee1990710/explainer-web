import type { CanvasNodeData } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { modelRestrictions } from '@/service/canvas/core/model-restrictions';
import { motionOutputType } from '@/service/canvas/catalog/motion-models';

export const isMotionTool = (id: string) => Boolean(motionOutputType(id));
// The sidebar groups these tools without changing their catalog category.
export const EXPLAINER_VIDEO_ID = 'scro:explainer-video';
export const sidebarCategory = (spec: CanvasModelSpec) =>
  spec.id === EXPLAINER_VIDEO_ID || isMotionTool(spec.id) ? 'motion-graphics' : spec.category;

export function motionDefaults(spec: CanvasModelSpec): CanvasNodeData {
  const video = spec.output.type === 'video';
  return {
    modelId: spec.id, status: 'idle', prompt: '', aspectRatio: '16:9',
    resolution: modelRestrictions(spec).defaultResolution ?? (video ? '720p' : '2k'),
    ...(video ? { durationSeconds: spec.defaultDurationSeconds ?? 5, toolParams: { motionFps: 30, motionLoop: false } } : {}),
  };
}
