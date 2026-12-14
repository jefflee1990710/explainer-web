import { z } from 'zod';

// Personal, canvas-scoped defaults. Explicit null clears one preference.
const preference = z.string().trim().min(1).max(300).nullable().optional();
export const memoryPatch = z.object({
  character: preference, visualStyle: preference, language: preference, voice: preference,
  aspectRatio: preference, preferredModels: preference, typography: preference,
  brandColors: preference, platform: preference, audience: preference,
}).strict();
export type ProjectMemory = Partial<Record<keyof z.infer<typeof memoryPatch>, string>>;

const text = z.string().trim().min(1).max(1200);
const id = z.string().trim().min(1).max(100);
export const creativePlan = z.object({
  goal: z.enum(['image','video','reel','edit']),
  aspectRatio: id.optional(), durationSec: z.number().positive().optional(),
  language: id.optional(), visualStyle: text.optional(), characters: z.array(id).max(20).optional(),
  finalOutput: z.enum(['image','video','sequence']).optional(),
  scenes: z.array(z.object({
    id, visualDescription: text, purpose: text.optional(), durationSec: z.number().positive().optional(),
    imagePrompt: text.optional(), videoPrompt: text.optional(), spokenLine: text.optional(),
    onScreenText: text.optional(), transition: id.optional(), referenceIds: z.array(id).max(20).optional(),
    groupId: id.optional(), outputNodeId: id.optional(),
  })).min(1).max(80),
});
export type CreativePlan = z.infer<typeof creativePlan>;
