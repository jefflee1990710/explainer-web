import type { CanvasJob } from '@/model/canvas';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import { isAllowedCanvasMediaUrl } from '@/service/canvas/execution/media-url-guard';

type Source = Pick<CanvasJob, 'clerkUserId'|'status'|'outputKind'|'outputUrl'|'modelId'|'createdAt'|'chargedUsd'|'refundedAt'|'refundedUsd'>;

// Only provider generation jobs qualify, not media nodes, upscales or local exports.
export function eligibleVideo(job: Source, uid: string, from: number, end: number) {
  return job.clerkUserId === uid && job.status === 'completed' && job.outputKind === 'video' &&
    job.createdAt.getTime() >= from && job.createdAt.getTime() < end &&
    job.chargedUsd > 0 && job.chargedUsd <= 1 && !job.refundedAt && !job.refundedUsd &&
    /^(openrouter|minimax|google|argolink|higgsfield):/.test(job.modelId) &&
    !/upscale|video-edit|aleph-2/.test(job.modelId) && findCanvasModel(job.modelId)?.output.type === 'video' &&
    !!job.outputUrl && isAllowedCanvasMediaUrl(job.outputUrl);
}
