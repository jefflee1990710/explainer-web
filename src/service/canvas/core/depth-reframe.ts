import { z } from 'zod';
import { canvasAspectRatioSchema, type CanvasNode } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import type { ResolvedCanvasInputs } from './graph/inputs';
import { styleTransferImageModels, type StyleTransferRun } from './style-transfer';
import { OPENROUTER_ACCOUNT_IMAGE_MODELS } from '@/service/openrouter/account-media-models';
import { buildReframePrompt } from './reframe-prompt';

// Match the closest standard within 1% symmetric relative error; never crop snapshots.
export function reframeRatio(width: number, height: number) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 2 || height < 2) return undefined;
  let nearest: (typeof canvasAspectRatioSchema.options)[number] | undefined;
  let smallestError = Infinity;
  for (const ratio of canvasAspectRatioSchema.options) {
    const [w, h] = ratio.split(':').map(Number);
    const a = width * h, b = height * w;
    const difference = Math.abs(a - b);
    const error = difference / Math.max(a, b);
    if (difference * 100 <= Math.max(a, b) && error < smallestError) {
      nearest = ratio;
      smallestError = error;
    }
  }
  return nearest;
}

export function reframeModels(catalog: readonly CanvasModelSpec[], extra: number, ratio?: string) {
  return styleTransferImageModels(catalog).filter(m => {
    if (!['google', 'minimax', 'openrouter'].includes(m.provider) || m.runtimeStatus === 'unavailable' ||
        !m.basePriceUsd || !m.supportsAspectRatio || (ratio && !m.presets.includes(ratio))) return false;
    const account = m.provider === 'openrouter' && OPENROUTER_ACCOUNT_IMAGE_MODELS.find(a => a.id === m.providerModelId);
    if (account && ratio && !account.aspects.includes(ratio)) return false;
    return m.inputs.some(p => p.id === 'refImages' && p.multiple && p.maxConnections >= extra + 2);
  });
}

export function reframeSizes(model: CanvasModelSpec) {
  if (!model.supportsResolution) return [];
  const account = OPENROUTER_ACCOUNT_IMAGE_MODELS.find(a => a.id === model.providerModelId);
  return (['1k', '2k', '4k'] as const).filter(size => !account ||
    (account.resolutions.includes(size.toUpperCase()) && size !== '4k'));
}

export function prepareReframeRun(node: CanvasNode, inputs: ResolvedCanvasInputs, catalog: readonly CanvasModelSpec[]): StyleTransferRun {
  const { aspectRatio, resolution, toolParams } = node.data;
  const view = toolParams?.snapshotUrl;
  const { originalImage, depthMap, refImages, reframeRefRoles = [] } = inputs;
  const spec = reframeModels(catalog, refImages.length, aspectRatio).find(m => m.id === toolParams?.imageModelId);
  if (!spec || !aspectRatio || (spec.supportsResolution ? !reframeSizes(spec).some(r => r === resolution) : resolution !== undefined)) {
    return { ok: false, reason: 'Unsupported image model, ratio, resolution or reference count.', missingRequiredFields: ['imageModelId'] };
  }
  // Some providers deduplicate by URL. Reject ambiguous numbering before billing.
  if (typeof view !== 'string' || !view || !originalImage || !depthMap ||
      new Set([view, originalImage, depthMap, ...refImages]).size !== refImages.length + 3 || reframeRefRoles.length !== refImages.length) {
    return { ok: false, reason: 'Missing or ambiguous camera inputs.', missingRequiredFields: ['snapshotUrl'] };
  }
  const assets = refImages.map((url, i) => ({ url, role: reframeRefRoles[i] }))
    .sort((a,b) => Number(a.role === 'outfit') - Number(b.role === 'outfit'));
  const prompt = buildReframePrompt(['view', 'original', ...assets.map(a => a.role)], inputs.prompt ?? '');
  // MiniMax slices at 32,000 UTF-16 units, which would remove the final constraints.
  if (spec.provider === 'minimax' && prompt.length > 32_000) {
    return { ok: false, reason: 'Shorten the prompt for MiniMax.', missingRequiredFields: ['prompt'] };
  }
  return { ok: true, spec, inputs: {
    prompt,
    refImages: [view, originalImage, ...assets.map(a => a.url)], videos: [],
    reframeRefRoles: assets.map(a => a.role),
  } };
}

// Compare what the editor showed before upload with the first server quote.
// Only include resolved inputs and persisted settings, never transient React Flow state.
export async function reframeEditorVersion(data: CanvasNode['data'], inputs: ResolvedCanvasInputs) {
  const state = JSON.stringify([
    data.toolParams?.imageModelId, data.resolution, data.lastJobId,
    cameraV1Schema.safeParse(data.toolParams?.camera).data,
    inputs.originalImage, inputs.depthMap, inputs.prompt, inputs.refImages, inputs.reframeRefRoles,
  ]);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state));
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
}

// Degrees, millimetres, and scene units. Distance is the single Dolly control.
export const CAMERA_LIMITS = {
  truck: [-0.15, 0.15], pedestal: [-0.15, 0.15], distance: [0.8, 1.2],
  orbitX: [-15, 15], orbitY: [-15, 15], pan: [-12, 12], tilt: [-12, 12], roll: [-15, 15],
  focalLength: [20, 70], strength: [0, 1], amplitude: [0, 1], pivotU: [0, 1], pivotV: [0, 1],
} as const;

const bounded = ([min, max]: readonly [number, number]) => z.number().finite().min(min).max(max);
export const cameraV1Schema = z.strictObject({
  version: z.literal(1),
  truck: bounded(CAMERA_LIMITS.truck), pedestal: bounded(CAMERA_LIMITS.pedestal),
  distance: bounded(CAMERA_LIMITS.distance), orbitX: bounded(CAMERA_LIMITS.orbitX),
  orbitY: bounded(CAMERA_LIMITS.orbitY), pan: bounded(CAMERA_LIMITS.pan),
  tilt: bounded(CAMERA_LIMITS.tilt), roll: bounded(CAMERA_LIMITS.roll),
  focalLength: bounded(CAMERA_LIMITS.focalLength), strength: bounded(CAMERA_LIMITS.strength),
  amplitude: bounded(CAMERA_LIMITS.amplitude), pivotU: bounded(CAMERA_LIMITS.pivotU),
  pivotV: bounded(CAMERA_LIMITS.pivotV),
});
export type CameraV1 = z.infer<typeof cameraV1Schema>;

export const DEPTH_ESTIMATION_MODEL_ID = 'scro:depth-estimation';
export const DEPTH_REFRAME_MODEL_ID = 'scro:depth-reframe';

// Versions identify actual server-resolved outputs, not reusable graph node IDs.
export type DepthSource = {
  width: number;
  height: number;
  version: string;
  derivedFrom?: string;
};

export function validateDepthPair(original: DepthSource, map: DepthSource): string | null {
  if (!original.version.trim() || !map.version.trim()) return 'Missing image version.';
  if (!Number.isSafeInteger(original.width) || original.width <= 0 ||
      !Number.isSafeInteger(original.height) || original.height <= 0 ||
      original.width !== map.width || original.height !== map.height) {
    return 'Depth map dimensions must match the original image.';
  }
  // External maps have no provenance; the user is responsible for alignment.
  if (map.derivedFrom !== undefined && map.derivedFrom !== original.version) {
    return 'Depth map belongs to a different original image version.';
  }
  return null;
}
