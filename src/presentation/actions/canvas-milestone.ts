'use server';

import { createHash } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { canvasJobsCollection, uxEventsCollection } from '@/dao';
import { uxEventSchema } from '@/model/ux-event';
import { getAuthSession } from '@/service/auth';

// One atomic receipt per account, even across tabs, projects and polling loops.
export async function recordCanvasMilestone(event: 'assistant_first_message' | 'first_generation_completed', jobId?: string) {
  try {
    const session = await getAuthSession();
    if (!session || (event !== 'assistant_first_message' && event !== 'first_generation_completed')) return false;
    const clerkUserId = session.uid;
    if (event === 'first_generation_completed') {
      if (!jobId || !ObjectId.isValid(jobId)) return false;
      const completed = await (await canvasJobsCollection()).findOne({ _id: new ObjectId(jobId), clerkUserId, status: 'completed' }, { projection: { _id: 1 } });
      if (!completed) return false;
    }
    const _id = new ObjectId(createHash('sha256').update(`${event}:${clerkUserId}`).digest('hex').slice(0, 24));
    const receipt = uxEventSchema.parse({ _id, event, clerkUserId, source: 'server', category: 'editor', path: '/app/canvas', createdAt: new Date() });
    const result = await (await uxEventsCollection()).updateOne({ _id }, { $setOnInsert: receipt }, { upsert: true });
    return result.upsertedCount === 1;
  } catch {
    return false; // Analytics must never block editing or generation.
  }
}
