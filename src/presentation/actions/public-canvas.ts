'use server';

import { requireAppUser } from '@/service/auth';
import { managePublicLink, copyPublicCanvas } from '@/service/canvas/sharing/public';

export async function publicCanvasLinkAction(canvasId: string, action: 'get' | 'enable' | 'disable') {
  const user = await requireAppUser();
  return managePublicLink(user.clerkUserId, canvasId, action);
}

export async function copyPublicCanvasAction(token: string) {
  const user = await requireAppUser();
  return copyPublicCanvas(user.clerkUserId, token);
}
