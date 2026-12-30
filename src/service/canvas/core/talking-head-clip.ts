import { addUsd } from '@/service/billing/usd';
import { googleStudioImageUserUsd, GOOGLE_STUDIO_NANO_BANANA_PRO } from '@/service/google/studio-price';
import { openRouterVideoUserUsd } from '@/service/openrouter/media-price';
import { OPENROUTER_HEYGEN_AVATAR_6_VIDEO_MODEL, HEYGEN_AVATAR_6_DEFAULT_PROMPT } from '@/service/openrouter/generate';
import { templates } from '@/service/canvas/core/prompt-templates';

export const TALKING_HEAD_CLIP_MODEL_ID = 'scro:talking-head-clip';
export const TALKING_HEAD_CLIP_IMAGE_MODEL = GOOGLE_STUDIO_NANO_BANANA_PRO;
export const TALKING_HEAD_CLIP_VIDEO_MODEL = OPENROUTER_HEYGEN_AVATAR_6_VIDEO_MODEL;
export const TALKING_HEAD_CLIP_MAX_SECONDS = 120;

const avatarItems = templates.avatar.flatMap(group => group.items);

export function talkingHeadVideoModel() {
  return TALKING_HEAD_CLIP_VIDEO_MODEL;
}

export function talkingHeadClipMaxSeconds() {
  return TALKING_HEAD_CLIP_MAX_SECONDS;
}

export function talkingHeadMotionPrompt(template?: unknown) {
  const item = avatarItems.find(entry => entry.key === template);
  return item?.prompt ?? HEYGEN_AVATAR_6_DEFAULT_PROMPT;
}

export function talkingHeadFirstFramePrompt(input: { template?: unknown; hasBackground: boolean; lighting?: string }) {
  const framing = input.template === 'walk'
    ? 'Full-body shot with both feet visible and clear floor space to walk, facing the camera. Arms relaxed at the sides, ready to walk.'
    : input.template === 'still'
      ? 'Steady medium shot from the waist up, facing the camera.'
      : 'Front-facing presenter shot, mouth slightly parted as if about to speak.';
  const lighting = input.lighting?.trim();
  return [
    'Create one photorealistic first frame for a talking-head video.',
    'Image 1 is the character identity. Keep the same face, hair, age and clothing.',
    input.hasBackground ? 'Image 2 is the scene background. Place the character naturally in that location.' : 'Use a clean, uncluttered background.',
    lighting ? `Keep Image 1 natural skin tone and original clothing colors. White fabric stays white. Gently match Image 2 key light: direction, softness, and a light ambient cast only. ${lighting}` : '',
    framing,
    'Clear unobstructed lips and eyes looking at the camera. No text, captions, logos or extra people.',
  ].filter(Boolean).join(' ');
}

export function estimateTalkingHeadClipSeconds(transcript: string) {
  const text = transcript.trim();
  const cjkChars = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const latinWords = text.replace(/[\u4e00-\u9fff]/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  return Math.min(TALKING_HEAD_CLIP_MAX_SECONDS, Math.max(5, Math.ceil(cjkChars / 4 + latinWords / 2.5)));
}

export function talkingHeadClipCostUsd(params: {
  durationSeconds?: number;
  resolution?: string;
  referenceImages?: number;
}) {
  const seconds = Math.min(TALKING_HEAD_CLIP_MAX_SECONDS, Math.max(5, Math.round(params.durationSeconds ?? 15)));
  return addUsd(
    googleStudioImageUserUsd(TALKING_HEAD_CLIP_IMAGE_MODEL, {
      resolution: params.resolution, referenceImages: params.referenceImages ?? 1,
    }),
    addUsd(0.02, openRouterVideoUserUsd(TALKING_HEAD_CLIP_VIDEO_MODEL, {
      durationSeconds: seconds, resolution: '1080p',
    })),
  );
}
