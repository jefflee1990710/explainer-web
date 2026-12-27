'use server';

import { ObjectId } from 'mongodb';
import { canvasJobsCollection } from '@/dao';
import { recordFirst } from '@/service/analytics/canvas-milestones';
import { getAuthSession } from '@/service/auth';

// The legacy any-job milestone remains independent of server-side output types.
export async function recordCanvasMilestone(event: 'assistant_first_message' | 'first_generation_completed' | 'first_output_downloaded', jobId?: string) {
  try {
    const session = await getAuthSession();
    if (!session || (event !== 'assistant_first_message' && event !== 'first_generation_completed' && event !== 'first_output_downloaded')) return false;
    const clerkUserId = session.uid;
    if (event === 'first_generation_completed') {
      if (!jobId || !ObjectId.isValid(jobId)) return false;
      const completed = await (await canvasJobsCollection()).findOne({ _id: new ObjectId(jobId), clerkUserId, status: 'completed' }, { projection: { _id: 1 } });
      if (!completed) return false;
    }
    return await recordFirst(event, clerkUserId);
  } catch {
    return false;
  }
}
