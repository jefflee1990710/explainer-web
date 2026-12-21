import { ObjectId } from 'mongodb';
import { canvasProjectsCollection } from '@/dao/canvas';
import { canvasOpensCollection } from '@/dao/canvas-opens';
import { canvasMemberFilter } from '@/service/canvas/sharing/access';

type Projects = Awaited<ReturnType<typeof canvasProjectsCollection>>;
type Opens = Awaited<ReturnType<typeof canvasOpensCollection>>;

export async function recordCanvasOpen(
  clerkUserId: string,
  canvasId: string,
  deps: {
    projects: () => Promise<Pick<Projects, 'findOne'>>;
    opens: () => Promise<Pick<Opens, 'updateOne'>>;
  } = { projects: canvasProjectsCollection, opens: canvasOpensCollection },
): Promise<void> {
  if (typeof canvasId !== 'string' || !ObjectId.isValid(canvasId)) return;
  const openedAt = new Date();
  const _id = new ObjectId(canvasId);
  const project = await (await deps.projects()).findOne(
    { _id, ...canvasMemberFilter(clerkUserId) },
    { projection: { _id: 1 } },
  );
  if (!project) return;

  // Concurrent tabs may finish out of order; only advance this project's timestamp.
  await (await deps.opens()).updateOne(
    { _id: clerkUserId },
    { $max: { [`opens.${_id.toHexString()}`]: openedAt } },
    { upsert: true },
  );
}

// History is not authorization: callers join these timestamps to current memberships.
export async function listRecentCanvasOpens(
  clerkUserId: string,
  opens: () => Promise<{
    findOne(filter: { _id: string }): Promise<{ opens: Record<string, Date> } | null>;
  }> = canvasOpensCollection,
): Promise<Record<string, string>> {
  const history = await (await opens()).findOne({ _id: clerkUserId });
  return Object.fromEntries(Object.entries(history?.opens ?? {}).map(([id, date]) => [id, date.toISOString()]));
}
