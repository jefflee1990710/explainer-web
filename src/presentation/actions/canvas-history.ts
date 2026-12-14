'use server';
import { requireAppUser } from '@/service/auth';
import { getCanvasRevision, listCanvasRevisions } from '@/service/canvas/history/read';
import { previewCanvasRevision, restoreCanvasRevision } from '@/service/canvas/history/restore';
import { notifyGraphSaved } from '@/service/canvas/use-cases/notify-graph-saved';
import { serializeCanvasProject } from '@/presentation/serialize/canvas';

export async function listCanvasRevisionsAction(canvasId: string, before?: number) {
  const user = await requireAppUser();
  return listCanvasRevisions(user.clerkUserId, canvasId, before);
}
export async function getCanvasRevisionAction(canvasId: string, version: number) {
  const user = await requireAppUser();
  return getCanvasRevision(user.clerkUserId, canvasId, version);
}
export async function previewCanvasRevisionAction(canvasId: string, version: number) {
  const user = await requireAppUser();
  return previewCanvasRevision(user.clerkUserId, canvasId, version);
}
export async function restoreCanvasRevisionAction(canvasId: string, version: number) {
  const user = await requireAppUser();
  const result = await restoreCanvasRevision(user.clerkUserId, canvasId, version);
  if (!result.ok) return result;
  await notifyGraphSaved(canvasId);
  return { ok: true as const, project: serializeCanvasProject(result.project, user.clerkUserId) };
}
