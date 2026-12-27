import { createHash } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { uxEventsCollection } from '@/dao/ux-events';
import type { CanvasJob } from '@/model/canvas';
import { SEQUENCE_MODEL_ID } from '@/model/canvas-sequence';
import { inferUxEventCategory, type CanvasMilestone } from '@/model/ux-event';

// Preserve the legacy receipt key across tabs, workers and deployments.
export async function recordFirst(
  event: CanvasMilestone | 'assistant_first_message', clerkUserId: string,
  createdAt = new Date(), collection = uxEventsCollection,
) {
  try {
    const events = await collection();
    if (event === 'topup_after_insufficient_credit') {
      const blocked = await events.findOne({ clerkUserId, source: 'server', event: 'workflow_insufficient_credit',
        createdAt: { $lt: createdAt } }, { projection: { _id: 1 } });
      if (!blocked) return false;
    }
    const _id = new ObjectId(createHash('sha256').update(`${event}:${clerkUserId}`).digest('hex').slice(0, 24));
    const result = await events.updateOne({ _id }, { $setOnInsert: {
      event, clerkUserId, source: 'server', category: inferUxEventCategory(event),
      ...(event === 'topup_after_insufficient_credit' ? {} : { path: '/app/canvas' }),
    }, $min: { createdAt } }, { upsert: true });
    return result.upsertedCount === 1;
  } catch {
    return false; // Analytics cannot fail a committed job or wallet grant.
  }
}

// A Sequence is an edit, not a generated video. Ignore other FFmpeg edits.
export function outputMilestone(job: CanvasJob): CanvasMilestone | undefined {
  if (job.status !== 'completed' || !job.outputUrl?.trim()) return;
  if (job.modelId === SEQUENCE_MODEL_ID && job.outputKind === 'video') return 'first_sequence_completed';
  if (job.provider === 'ffmpeg') return;
  if (job.outputKind === 'image') return 'first_image_generated';
  if (job.outputKind === 'video') return 'first_video_generated';
}

export async function recordCommittedOutput(job: CanvasJob) {
  const event = outputMilestone(job);
  if (event) await recordFirst(event, job.clerkUserId, job.updatedAt);
}
