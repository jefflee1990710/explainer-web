import { ObjectId } from 'mongodb';
import type { CanvasJob, CanvasNode } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { isKlingDraftId } from '@/service/higgsfield/canvas-video';
import { HIGGSFIELD_KLING_45_ID } from '../../catalog/higgsfield-models';
import { estimateCanvasModelCostUsd } from '../../catalog/pricing';
import type { CanvasExecutorDeps, SubmitCanvasNodeJobInput } from './deps';

// Only an explicit, separately quoted action can promote the current paid draft.
export async function prepareKlingFinalization(input: SubmitCanvasNodeJobInput, node: CanvasNode,
  spec: CanvasModelSpec, deps: CanvasExecutorDeps): Promise<CanvasJob | undefined> {
  const confirmation = input.finalizeDraft;
  if (!confirmation || typeof confirmation.jobId !== 'string' || !ObjectId.isValid(confirmation.jobId) ||
      input.flowRunId || spec.id !== HIGGSFIELD_KLING_45_ID || node.data.lastJobId !== confirmation.jobId) return;
  const canvasId = new ObjectId(input.canvasId);
  const [draft] = await deps.findCanvasJobsByIds(canvasId, input.clerkUserId, [new ObjectId(confirmation.jobId)]);
  if (!draft || String(draft._id) !== confirmation.jobId || !canvasId.equals(draft.canvasId) ||
      draft.nodeId !== node.id || draft.clerkUserId !== input.clerkUserId || draft.provider !== 'higgsfield' ||
      draft.modelId !== spec.id || draft.providerModelId !== spec.providerModelId || draft.status !== 'completed' ||
      draft.refundedAt || !(draft.chargedUsd > 0) || draft.outputKind !== 'video' || !draft.outputUrl ||
      draft.outputUrl !== node.data.outputUrl || !isKlingDraftId(draft.externalJobId) ||
      draft.inputSnapshot?.resolution !== '480p' || draft.inputSnapshot.finalizeDraftId) return;
  const { durationSeconds, prompt, startImage, endImage, aspectRatio } = draft.inputSnapshot;
  if (typeof durationSeconds !== 'number' || !Number.isInteger(durationSeconds) || durationSeconds < 3 || durationSeconds > 45) return;
  const chargedUsd = estimateCanvasModelCostUsd(spec, {durationSeconds, resolution:'1080p'});
  if (confirmation.confirmedUsd !== chargedUsd) return;
  const now = deps.now();
  const _id = new ObjectId();
  const presetId = draft.presetId ?? spec.defaultPresetId;
  return {
    _id, canvasId, nodeId: node.id, clerkUserId: input.clerkUserId, modelId: spec.id, provider: spec.provider,
    providerModelId: spec.providerModelId, status: 'queued', presetId, chargedUsd, spendEventKey: `canvas:${_id}`,
    outputKind: 'video', createdAt: now, updatedAt: now,
    inputSnapshot: { sourceDraftJobId: confirmation.jobId, finalizeDraftId: draft.externalJobId,
      resolution: '1080p', durationSeconds, presetId, prompt, startImage, endImage, aspectRatio },
  };
}
