import { getDb } from '@/dao/mongo';
import { challengeWindow, publicPost } from './rules';

import { ObjectId } from 'mongodb';
import { canvasJobsCollection } from '@/dao/canvas';
import { eligibleVideo } from './video';

export async function selectedVideo(uid: string, id: unknown) {
  const event = campaign();
  if (!event?.open || typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id)) return null;
  const jobs = await canvasJobsCollection();
  const job = await jobs.findOne({ _id: new ObjectId(id), clerkUserId: uid });
  if (!job?.outputUrl || !eligibleVideo(job, uid, event.from, event.end)) return null;
  // Include earlier steps billed in the same run; separate runs still need review.
  let units = Math.round(job.chargedUsd * 10000);
  if (job.flowRunId) {
    const steps = jobs.find({ canvasId: job.canvasId, flowRunId: job.flowRunId, _id: { $ne: job._id } },
      { projection: { chargedUsd: 1, status: 1, clerkUserId: 1 } });
    for await (const step of steps) {
      if (step.status === 'failed') continue;
      if (step.status !== 'completed' || step.clerkUserId !== uid || !(step.chargedUsd >= 0)) return null;
      units += Math.round(step.chargedUsd * 10000);
    }
  }
  if (units > 10000) return null;
  return { jobId: job._id.toHexString(), videoUrl: job.outputUrl, modelId: job.modelId,
    generatedAt: job.updatedAt.toISOString(), chargedUsd: job.chargedUsd, runUsd: units / 10000 };
}

export type Entry = NonNullable<Awaited<ReturnType<typeof selectedVideo>>> & {
  _id: string; postId: string; url: string; createdAt: Date; approved?: boolean; winner?: boolean;
  approvedBy?: string; approvedAt?: Date; participationBonusAt?: Date;
};
export function campaign() {
  return challengeWindow(process.env.CHALLENGE_START_AT, process.env.CHALLENGE_RULES);
}

export async function entries() {
  return (await getDb()).collection<Entry>('scro_challenge_entries');
}

export async function gallery() {
  const rows = await (await entries()).find({ approved: true, jobId: { $exists: true } }, { projection: { _id: 0, url: 1, videoUrl: 1, winner: 1 } })
    .sort({ winner: -1, createdAt: -1 }).limit(60).toArray();
  return rows.flatMap(row => {
    const post = publicPost(row.url);
    return post ? [{ url: post.url, videoUrl: row.videoUrl, winner: row.winner === true }] : [];
  });
}

export async function submitEntry(uid: string, link: string, jobId: unknown) {
  const source = await selectedVideo(uid, jobId);
  if (!source) return 'ineligible';
  const post = publicPost(link);
  if (!post) return 'invalid';
  const collection = await entries();
  // The account key and post index enforce both limits even across simultaneous submissions.
  await collection.createIndex({ postId: 1 }, { unique: true });
  if (!campaign()?.open) return 'closed';
  try {
    await collection.insertOne({ _id: uid, ...source, ...post, createdAt: new Date() });
    return 'received';
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 11000) return 'duplicate';
    throw error;
  }
}
