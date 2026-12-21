import { ObjectId, type Filter } from 'mongodb';
import { canvasJobsCollection } from '@/dao/canvas';
import type { CanvasJob } from '@/model/canvas';

export const mediaKinds = ['image', 'video', 'audio'] as const;
export type ResourceRow = Pick<CanvasJob, '_id' | 'modelId' | 'updatedAt'> & {
  outputKind: typeof mediaKinds[number];
  outputUrl: string;
  prompt: string;
};

type ResourceSearch = {
  kind: 'all' | ResourceRow['outputKind'];
  query: string;
  matchingModelIds: string[];
  cursor?: { updatedAt: string; id: string };
};

export function resourceFilter(clerkUserId: string, { kind, query, matchingModelIds, cursor }: ResourceSearch): Filter<CanvasJob> {
  // Scope by the job owner, not by membership in a shared canvas.
  const filter: Filter<CanvasJob> = {
    clerkUserId, status: 'completed',
    outputKind: kind === 'all' ? { $in: mediaKinds } : kind,
    outputUrl: /^https?:\/\/\S+$/i,
  };
  if (query) {
    const literal = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ 'inputSnapshot.prompt': literal }, { modelId: literal }, { modelId: { $in: matchingModelIds } }];
  }
  if (cursor) {
    const updatedAt = new Date(cursor.updatedAt);
    // Keep the cursor independent of search, even for jobs completed together.
    filter.$and = [{ $or: [{ updatedAt: { $lt: updatedAt } }, { updatedAt, _id: { $lt: new ObjectId(cursor.id) } }] }];
  }
  return filter;
}

export async function findResourceRows(clerkUserId: string, search: ResourceSearch, limit: number) {
  const jobs = await canvasJobsCollection();
  return jobs.find<ResourceRow>(resourceFilter(clerkUserId, search), {
    projection: {
      _id: 1, modelId: 1, outputKind: 1, outputUrl: 1, updatedAt: 1,
      // Never load the full job snapshot or long prompts into the gallery.
      prompt: { $cond: [{ $eq: [{ $type: '$inputSnapshot.prompt' }, 'string'] }, { $substrCP: ['$inputSnapshot.prompt', 0, 180] }, ''] },
    },
  }).sort({ updatedAt: -1, _id: -1 }).limit(limit).toArray();
}
