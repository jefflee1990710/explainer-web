import { z } from 'zod';

const field = z.string().trim().min(1);
const lightingSchema = z.object({
  keyDirection: field,
  intensity: field,
  color: field,
  shadows: field,
});

export type TalkingHeadLighting = z.infer<typeof lightingSchema>;

export const TALKING_HEAD_LIGHTING_FALLBACK =
  'Match Image 2 lighting exactly: key light direction, intensity, color temperature, and contact shadows.';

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
