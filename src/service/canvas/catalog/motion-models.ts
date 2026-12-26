import type { CanvasModelSpec } from '@/model/canvas-model';
import { MODEL_MARKUP } from '@/service/billing/pricing-policy';
import { mulUsd } from '@/service/billing/usd';
import { imageOutput, promptPort, refAudioPort, refImagesPort, videoOutput } from './ports';
import { flag, num, text } from './tool-param-specs';

const tools = [
  ['svg-image', 'SVG Image', 'image'],
  ['svg-animation', 'SVG Animation', 'video'],
  ['hyperframes', 'HyperFrames', 'video'],
  ['kinetic-text', 'Kinetic Text', 'video'],
  ['animated-chart', 'Animated Chart', 'video'],
  ['ui-animation', 'UI Animation', 'video'],
  ['svg-refine', 'SVG Refine', 'image'],
] as const;

export const MOTION_INPUT_TOKEN_LIMIT = 16_000;
export const MOTION_OUTPUT_TOKEN_LIMIT = 16_384;
// Preserve the existing fixed retail allowance independently of inference token limits.
const sceneAllowanceUsd = 0.11392;
// Internal CPU budget per PNG or per video second (up to 60 fps), scaled by pixel area.
const renderUsd = {
  image: { '1k': 0.001, '2k': 0.004, '4k': 0.016 },
  video: { '720p': 0.002, '1080p': 0.004, '4k': 0.016 },
};
const defaultResolution = { image: '2k', video: '720p' } as const;
const videoDuration = { defaultDurationSeconds: 5, minDurationSeconds: 1, maxDurationSeconds: 30 };

export function motionOutputType(id: string) {
  return tools.find(([slug]) => id === `scro:${slug}` || id === slug)?.[2];
}

export function motionResolutions(type: 'image' | 'video') {
  return Object.keys(renderUsd[type]);
}

// Charge the fixed scene allowance plus the requested render; round only the final retail price.
export function motionCostUsd(type: 'image' | 'video', resolution: string = defaultResolution[type], seconds?: number) {
  const rates: Record<string, number> = renderUsd[type];
  if (!Object.hasOwn(rates, resolution)) throw new Error('Unsupported motion resolution');
  const units = type === 'image' ? 1 : seconds ?? videoDuration.defaultDurationSeconds;
  if (!Number.isInteger(units) || units < videoDuration.minDurationSeconds || units > videoDuration.maxDurationSeconds) {
    throw new Error('Unsupported motion duration');
  }
  return mulUsd(sceneAllowanceUsd + rates[resolution] * units, MODEL_MARKUP);
}

export const MOTION_STATIC_MODELS: CanvasModelSpec[] = tools.map(([slug, name, type]) => ({
  id: `scro:${slug}`, provider: 'scro', providerModelId: slug, name, category: 'scro-tool',
  inputs: [promptPort(), refImagesPort(2, slug === 'ui-animation' || slug === 'svg-refine'),
    ...(slug === 'kinetic-text' ? [refAudioPort()] : [])],
  output: type === 'video' ? videoOutput() : imageOutput(),
  presets: ['16:9', '9:16', '1:1', '4:5', '4:3', '3:4'], defaultPresetId: '16:9',
  supportsAspectRatio: true, supportsResolution: true, supportsDuration: type === 'video',
  ...(type === 'video' ? videoDuration : {}),
  basePriceUsd: motionCostUsd(type), available: true,
  // The structured motionScene is editor-owned, not a scalar assistant setting.
  toolParams: [...(slug === 'hyperframes' ? [text('motionMode', 'standard or reel; default standard'), num('motionBpm', 40, 240, 'Whole-number BPM, default 120; reel mode only')] : []), num('motionFps', 24, 60, '24, 30 or 60 only'), text('motionBackground', 'transparent or hex color'),
    flag('motionLoop'), text('motionStyle'), text('motionColors'), text('motionFont'), text('motionData'),
    text('motionEdit'), flag('motionLocal')],
}));
