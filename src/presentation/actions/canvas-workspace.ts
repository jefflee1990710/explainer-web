"use server";

import { requireAppUser } from '@/service/auth';
import { listCanvasLibraryAssets } from '@/service/canvas/use-cases/projects';
import { loadOlderAgentMessages } from '@/service/canvas/use-cases/workspace';

export async function loadCanvasAssetsAction() {
  const user = await requireAppUser();
  return listCanvasLibraryAssets(user.clerkUserId);
}

export async function loadOlderAgentMessagesAction(canvasId: string, before: { id: string; createdAt: string }, threadId?: string) {
  const user = await requireAppUser();
  return loadOlderAgentMessages(user.clerkUserId, canvasId, before, threadId);
}
