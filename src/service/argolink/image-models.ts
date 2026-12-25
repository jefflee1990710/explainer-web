import { MODEL_MARKUP } from '@/service/billing/pricing-policy';
import { mulUsd } from '@/service/billing/usd';

// Only per-image SKUs. Token variants have a different settlement contract.
export const GPT_IMAGES = [
  { id: 'gpt-image-2', name: 'GPT Image 2', fourK: 0.02 },
  { id: 'gpt-image-2.5-flare', name: 'GPT Image 2.5 Flare', fourK: 0.02 },
  { id: 'gpt-image-2.5-sunburst', name: 'GPT Image 2.5 Sunburst', fourK: 0.02 },
  { id: 'gpt-image-2.6-flare', name: 'GPT Image 2.6 Flare', fourK: 0.015 },
  { id: 'gpt-image-2.6-sunburst', name: 'GPT Image 2.6 Sunburst', fourK: 0.015 },
] as const;
export const GPT_IMAGE_LIMIT = 16;
export const GPT_IMAGE_RESOLUTIONS = ['1k', '2k', '4k'] as const;
// Verified pixel sizes, in resolution order. The returned longest edge sets the tier.
export const GPT_IMAGE_SIZES = {
  '16:9': ['1024x576', '2048x1152', '3840x2160'],
  '9:16': ['576x1024', '1152x2048', '2160x3840'],
  '1:1': ['1024x1024', '1440x1440', '2160x2160'],
  '3:4': ['768x1024', '1440x1920', '2160x2880'],
  '4:3': ['1024x768', '1920x1440', '2880x2160'],
  '2:3': ['682x1024', '1152x1728', '2160x3240'],
} as const;

export function gptImageUserUsd(id: string, resolution = '2k') {
  const model = GPT_IMAGES.find(m => m.id === id);
  if (!model) throw new Error('Unsupported ArgoLink image model');
  return mulUsd(resolution.toLowerCase() === '4k' ? model.fourK : 0.015, MODEL_MARKUP);
}
