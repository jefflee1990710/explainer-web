"use server";

import { requireAppUser } from '@/service/auth';
import { stopTurn, turnKey } from '@/service/canvas-agent/turn-control';

export async function stopCanvasAgentTurnAction(canvasId: string, turnId: string) {
  const user = await requireAppUser();
  const key = turnKey(user.clerkUserId, canvasId, turnId);
  if (!key) return { ok: false as const, error: 'Invalid turn' };
  return stopTurn(key);
}
