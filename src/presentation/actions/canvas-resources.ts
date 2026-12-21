'use server';

import { requireAppUser } from '@/service/auth';
import { listCanvasResources, type ResourceRequest } from '@/service/canvas/use-cases/list-resources';

export async function loadCanvasResources(request: ResourceRequest) {
  const { clerkUserId } = await requireAppUser();
  return listCanvasResources(clerkUserId, request);
}
