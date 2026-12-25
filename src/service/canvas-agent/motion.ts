import type { CanvasNodeData } from '@/model/canvas';
import { motionOutputType } from '@/service/canvas/catalog/motion-models';
import { parseMotionScene } from '@/service/canvas/core/motion/scene';

// The editor owns structured scenes. Assistant edits only request a new, confirmed generation.
export function prepareMotionPatch(data: CanvasNodeData, patch: CanvasNodeData) {
  if (!motionOutputType(data.modelId ?? '')) return;
  if (patch.toolParams?.motionLocal === true) return 'Only the scene editor can enable motionLocal. Use motionEdit instead.';
  if (patch.toolParams?.motionEdit !== undefined || (patch.prompt !== undefined && data.toolParams?.motionLocal)) {
    patch.toolParams = { ...patch.toolParams, motionLocal: false };
  }
}

// Share a bounded layer index, never drawing commands, artwork URLs, text or keyframe payloads.
export function motionSummary(data: CanvasNodeData, full: boolean) {
  const params = data.toolParams;
  const generated = data.motionArtwork?.scene;
  const raw = params?.motionLocal ? params.motionScene ?? generated : generated ?? params?.motionScene;
  if (raw == null) return { hasScene: false };
  try {
    const { width, height, background, elements } = parseMotionScene(raw);
    return {
      hasScene: true, width, height, background, elementCount: elements.length,
      animatedCount: elements.filter(e => e.keyframes?.length).length,
      ...(full && { layers: elements.slice(0, 16).map(({ id, type }) => ({ id, type })) }),
    };
  } catch {
    return { hasScene: false, invalidScene: true };
  }
}

// Persisted parameters may be malformed. Never echo nested payloads or URLs in chat or XML.
export function motionParamPreview(params: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(params).flatMap<[string, unknown]>(([key, value]) => {
    if (key === 'motionScene') return [];
    if (typeof value === 'string') return [[key, value.slice(0, 512).replace(/(?:https?:\/\/|data:|blob:)\S+/gi, '[URL]')]];
    return typeof value === 'number' || typeof value === 'boolean' ? [[key, value]] : [];
  }));
}
