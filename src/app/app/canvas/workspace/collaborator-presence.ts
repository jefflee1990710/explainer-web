import { z } from "zod";

export const collaboratorPresenceSchema = z.object({
  sessionId: z.string().min(1).max(100),
  cursor: z.object({ x: z.number().finite().min(-1e7).max(1e7), y: z.number().finite().min(-1e7).max(1e7) }).nullable(),
  updatedAt: z.number().finite(),
});

const COLORS = ["#f472b6", "#60a5fa", "#fbbf24", "#34d399", "#c084fc", "#fb7185", "#22d3ee", "#a3e635"];

export function collaboratorColor(userId: string): string {
  let hash = 0;
  for (let index = 0; index < userId.length; index++) hash = ((hash << 5) - hash + userId.charCodeAt(index)) | 0;
  return COLORS[(hash >>> 0) % COLORS.length];
}
