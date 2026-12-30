import { z } from 'zod';

const field = z.string().trim().min(1);
const lightingSchema = z.object({
  keyDirection: field,
  intensity: field,
  color: field,
  shadows: field,
});

export type TalkingHeadLighting = z.infer<typeof lightingSchema>;

export const TALKING_HEAD_LIGHTING_ANALYSIS_PROMPT = [
  'Analyze only the lighting of this background photo.',
  'Return JSON only: {"keyDirection":"...","intensity":"...","color":"...","shadows":"..."}.',
  'keyDirection: where the main light comes from, e.g. upper left, camera right, overhead.',
  'intensity: hard or soft, bright or dim.',
  'color: slight ambient tint only, e.g. mild daylight or mild warm indoor. Do not use cinematic, golden hour, or color-grade language.',
  'shadows: direction and hardness of cast shadows.',
  'If unsure, say unspecified. Do not invent a studio look.',
].join(' ');

export const TALKING_HEAD_LIGHTING_FALLBACK =
  'Gently match Image 2 key light direction and softness. Keep natural skin tone and original clothing colors. White fabric stays white.';

export function parseTalkingHeadLighting(raw: string): TalkingHeadLighting {
  const text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return lightingSchema.parse(JSON.parse(text));
  } catch {
    throw new Error('Invalid talking-head lighting analysis');
  }
}

export function formatTalkingHeadLighting(lighting: TalkingHeadLighting) {
  return [
    `Key light from ${lighting.keyDirection}.`,
    `Intensity: ${lighting.intensity}.`,
    `Color: ${lighting.color}.`,
    `Shadows: ${lighting.shadows}.`,
  ].join(' ');
}
