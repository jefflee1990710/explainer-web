import type { CanvasJob } from '@/model/canvas';
import type { RenderLease } from './ffmpeg-lease';

// In-memory ledger for isolated FFmpeg command tests, never used by the worker.
export async function fixtureClaim(job: CanvasJob): Promise<RenderLease> {
  return {
    token: 'fixture',
    renew: async () => true,
    publish: async (node, update, writers) => {
      await writers.updateCanvasJob(job._id, job.clerkUserId, update);
      await writers.updateCanvasNodeState(node);
    },
  };
}
