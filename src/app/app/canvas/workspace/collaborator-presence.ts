import { z } from "zod";

export const collaboratorPresenceSchema = z.object({
  sessionId: z.string().min(1).max(100),
  name: z.string().trim().max(80).optional(),
  avatarUrl: z.string().max(2048).regex(/^https:\/\//i).optional(),
  cursor: z.object({ x: z.number().finite().min(-1e7).max(1e7), y: z.number().finite().min(-1e7).max(1e7) }).nullable(),
  updatedAt: z.number().finite(),
});

const COLORS = ["#f472b6", "#60a5fa", "#fbbf24", "#34d399", "#c084fc", "#fb7185", "#22d3ee", "#a3e635"];

export function onlineSessions(members: readonly {clientId?: string; connectionId?: string; data?: unknown}[], sessionId: string) {
  const used = new Set<string>();
  // Sort before resolving palette collisions so every browser draws the same colors.
  return members.flatMap(member => {
    const parsed = collaboratorPresenceSchema.safeParse(member.data);
    if (!parsed.success || !member.clientId) return [];
    const data = parsed.data;
    return [{ id: `${member.connectionId}:${data.sessionId}`, session: data.sessionId, self: data.sessionId === sessionId, name: data.name || `Editor ${member.clientId.slice(-4)}`, avatarUrl: data.avatarUrl, cursor: data.cursor }];
  }).sort((a,b)=>a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(peer => {
    let color = collaboratorColor(peer.session);
    while (used.has(color) && used.size < COLORS.length) color = COLORS[(COLORS.indexOf(color)+1) % COLORS.length];
    if (used.has(color)) color = `hsl(${(used.size * 137.508) % 360} 78% 65%)`;
    used.add(color);
    return {...peer, color};
  });
}

export function collaboratorColor(userId: string): string {
  let hash = 0;
  for (let index = 0; index < userId.length; index++) hash = ((hash << 5) - hash + userId.charCodeAt(index)) | 0;
  return COLORS[(hash >>> 0) % COLORS.length];
}
