import type { CanvasNode } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { styleIdSchema } from '@/model/style-id';
import { isCanvasUploadUrl } from '@/service/canvas-agent/chat-images';
import type { ResolvedCanvasInputs } from './graph';
import { styleTransferImageModels, type StyleTransferRun } from './style-transfer';

export const SKETCH_TO_IMAGE_MODEL_ID = 'scro:sketch-to-image';

// Canvas uploads use a generated filename and a MIME-derived extension.
function uploadedImage(value: unknown, pngOnly = false): value is string {
  if (typeof value !== 'string' || !isCanvasUploadUrl(value)) return false;
  const url = new URL(value);
  return url.href === value && !url.search && !url.hash &&
    /^\/canvas\/uploads\/[^/]+\/[\w-]+\.(png|jpg|webp)$/.test(url.pathname) &&
    (!pngOnly || url.pathname.endsWith('.png'));
}

// Count pending wires in preflight and actual outputs at dispatch.
export function sketchSettings(node: CanvasNode, wires: number, catalog?: readonly CanvasModelSpec[], complete = true) {
  const { sketchUrl, referenceUrl, imageModelId, styleId = 'auto' } = node.data.toolParams ?? {};
  const errors: Record<string, string> = {};
  if ((complete || sketchUrl !== undefined) && !uploadedImage(sketchUrl, true)) errors.sketchUrl = 'sketchUrl requires a Canvas PNG upload.';
  if (referenceUrl !== undefined && !uploadedImage(referenceUrl)) errors.referenceUrl = 'referenceUrl requires a Canvas image upload.';
  if (styleId !== 'auto' && !styleIdSchema.safeParse(styleId).success) errors.styleId = 'Choose a valid styleId.';
  const spec = catalog && styleTransferImageModels(catalog).find(s => s.id === imageModelId);
  if ((complete || imageModelId !== undefined) && (typeof imageModelId !== 'string' || !imageModelId.trim() || (catalog && !spec))) {
    errors.imageModelId = 'Select an available reference-capable imageModelId.';
  }
  if (spec) {
    const max = spec.inputs.find(p => p.id === 'refImages')?.maxConnections ?? 1;
    const total = 1 + Number(Boolean(referenceUrl)) + wires;
    if (total > max) errors.refImages = `${spec.name} accepts at most ${max} images including the sketch and uploaded reference. Got ${total}.`;
  }
  return { errors, spec, sketchUrl, referenceUrl, styleId };
}

export function prepareSketchToImageRun(node: CanvasNode, inputs: ResolvedCanvasInputs, catalog: readonly CanvasModelSpec[]): StyleTransferRun {
  const { errors, spec, sketchUrl, referenceUrl, styleId } = sketchSettings(node, inputs.refImages.length, catalog);
  if (!spec || typeof sketchUrl !== 'string' || typeof styleId !== 'string' || Object.keys(errors).length) {
    return { ok: false, reason: Object.values(errors).join(' '), missingRequiredFields: Object.keys(errors) };
  }
  const refImages = [sketchUrl, ...(typeof referenceUrl === 'string' ? [referenceUrl] : []), ...inputs.refImages];
  const prompt = [
    'Turn the sketch in image 1 into a finished illustration or photograph. Preserve its composition, framing, poses and relative placement. Replace rough marks with finished details.',
    refImages.length > 1 && 'Use the remaining images for appearance, materials and colors only. Keep the composition of image 1.',
    styleId !== 'auto' && `Render in the ${styleId.replaceAll('-', ' ')} style.`,
    inputs.prompt?.trim(),
  ].filter(Boolean).join(' ');
  return { ok: true, spec, inputs: { prompt, refImages, videos: [] } };
}
