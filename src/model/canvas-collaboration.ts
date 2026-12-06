import { z } from "zod";

export const collaborativeFieldSchema = z.enum(["prompt", "negativePrompt", "text"]);
export type CollaborativeField = z.infer<typeof collaborativeFieldSchema>;
export const textUpdateRequestSchema = z.object({
  nodeId: z.string().min(1).max(200),
  field: collaborativeFieldSchema,
  generation: z.string().uuid(),
  update: z.string().min(1).max(349_528).regex(/^[A-Za-z0-9+/]+={0,2}$/),
});

export type CollaborativeTextSnapshot = {
  generation: string;
  state: string;
  value: string;
};
