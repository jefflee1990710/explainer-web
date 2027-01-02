// Sends a queued canvas job to the provider that owns its model.
// Callers keep importing dispatchQueuedCanvasJobById from "@/service/canvas/execution/executor".
// Provider-specific requests live in execution/providers/.

import { ObjectId } from "mongodb";
import { supportsVideoPromptMode } from '../../core/video-prompt-mode';
import { lockedOutputMessage } from '@/service/canvas/review';
import { rejectUnboundedCharge } from './budget';
import { canvasJobsCollection } from "@/dao";
import type { CanvasJob, CanvasNode } from "@/model/canvas";
import { markJobFailed } from "@/service/canvas/execution/job-ledger";
import type { CanvasOutfitRef, ResolvedCanvasInputs } from "@/service/canvas/core/graph";
import type { CanvasModelSpec } from "@/service/canvas/catalog/model-catalog";
import { LEGACY_ARGOLINK_KLING_JOB_SPEC } from '@/service/canvas/catalog/argolink-models';
import { findCanvasModel } from "@/service/canvas/catalog/model-catalog";
import {
  resolveDeps,
  toErrorMessage,
  type CanvasExecutorDeps,
  type SubmitCanvasNodeJobResult,
} from "@/service/canvas/execution/jobs/deps";
import { settleFailedJob } from "@/service/canvas/execution/jobs/settle";
import { retargetVideoStyleTransferJob } from "@/service/canvas/execution/video-style-transfer";
import { dispatchAdapterFor } from "@/service/canvas/execution/providers";

function outfitRefsFromSnapshot(value: unknown): CanvasOutfitRef[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const refs: CanvasOutfitRef[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (typeof record.handle !== "string" || typeof record.url !== "string") continue;
    refs.push({
      handle: record.handle,
      url: record.url,
      ...(typeof record.name === "string" ? { name: record.name } : {}),
      ...(typeof record.prompt === "string" ? { prompt: record.prompt } : {}),
    });
  }
  return refs.length > 0 ? refs : undefined;
}

function inputsFromSnapshot(snapshot: Record<string, unknown>): ResolvedCanvasInputs {
  const outfitRefs = outfitRefsFromSnapshot(snapshot.outfitRefs);
  return {
    prompt: typeof snapshot.prompt === "string" ? snapshot.prompt : undefined,
    image: typeof snapshot.image === "string" ? snapshot.image : undefined,
    startImage: typeof snapshot.startImage === "string" ? snapshot.startImage : undefined,
    endImage: typeof snapshot.endImage === "string" ? snapshot.endImage : undefined,
    refImages: Array.isArray(snapshot.refImages) ? snapshot.refImages.map(String) : [],
    video: typeof snapshot.video === "string" ? snapshot.video : undefined,
    videos: Array.isArray(snapshot.videos) ? snapshot.videos.map(String) : [],
    refAudio: typeof snapshot.refAudio === "string" ? snapshot.refAudio : undefined,
    overlayVideo: typeof snapshot.overlayVideo === "string" ? snapshot.overlayVideo : undefined,
    ...(Array.isArray(snapshot.audios) ? { audios: snapshot.audios.map(String) } : {}),
    ...(snapshot.sequenceSources && typeof snapshot.sequenceSources === "object"
      ? { sequenceSources: snapshot.sequenceSources as Record<string, string> }
      : {}),
    ...(outfitRefs ? { outfitRefs } : {}),
    ...(Array.isArray(snapshot.characterRefPositions)
      ? {
          characterRefPositions: snapshot.characterRefPositions
            .map(Number)
            .filter((n) => Number.isInteger(n) && n > 0),
        }
      : {}),
  };
}

export async function dispatchQueuedCanvasJobById(
  jobId: ObjectId,
  deps?: Partial<CanvasExecutorDeps>,
): Promise<CanvasJob | null> {
  const resolved = resolveDeps(deps);
  const readJob = async () => resolved.findCanvasJobById
    ? resolved.findCanvasJobById(jobId)
    : (await canvasJobsCollection()).findOne({ _id: jobId });
  const job = await readJob();
  if (!job || job.status !== "queued") return job;

  const project = resolved.findTrustedJobProject
    ? await resolved.findTrustedJobProject(job)
    : await resolved.findCanvasProject(job.canvasId, job.clerkUserId);
  const catalog = await resolved.getCatalog();
  // Only one of after() and the CPU worker may dispatch or fail this queued job.
  if (!await resolved.claimCanvasDispatch(jobId)) return readJob();

  if (project?.outputLocks?.some(lock=>lock.nodeId===job.nodeId)) {
    return settleFailedJob(job,lockedOutputMessage,resolved);
  }
  const node = project?.nodes.find((n) => n.id === job.nodeId);
  // A queued job must use the provider that was quoted at submission.
  const currentSpec = job.provider === 'argolink' && job.providerModelId === LEGACY_ARGOLINK_KLING_JOB_SPEC.providerModelId
    ? LEGACY_ARGOLINK_KLING_JOB_SPEC
    : findCanvasModel(job.modelId, catalog);
  const spec = currentSpec && job.provider === 'openrouter' && job.modelId === 'openrouter:meta/muse-video-2'
    ? { ...currentSpec, provider: 'openrouter' as const, providerModelId: 'meta/muse-video-2' }
    : currentSpec;
  if (!project || !node || !spec) {
    return settleFailedJob(job, "找不到畫布節點或模型規格", resolved);
  }

  // Limits may have changed since submission. Avoid sending a queued metered job.
  if (spec.category === 'text' && job.tokenCapUsd === undefined) {
    try { rejectUnboundedCharge('executionBudget' in project ? project.executionBudget : undefined); }
    catch (error) { return settleFailedJob(job, toErrorMessage(error, '無法確認畫布預算'), resolved); }
  }
  const snapshot = job.inputSnapshot ?? {};
  const snapshotDuration =
    typeof snapshot.durationSeconds === "number" && Number.isFinite(snapshot.durationSeconds)
      ? snapshot.durationSeconds
      : undefined;
  const savedData = snapshot.executionNodeData;
  const effectiveNode: CanvasNode = {
    ...node,
    data: {
      ...(savedData && typeof savedData === "object" ? savedData as CanvasNode["data"] : node.data),
      ...(typeof snapshot.resolution === "string" ? { resolution: snapshot.resolution as CanvasNode["data"]["resolution"] } : {}),
      ...(typeof snapshot.aspectRatio === "string" ? { aspectRatio: snapshot.aspectRatio as CanvasNode["data"]["aspectRatio"] } : {}),
      ...(typeof snapshot.negativePrompt === "string" ? { negativePrompt: snapshot.negativePrompt } : {}),
      ...(typeof snapshot.seed === "number" ? { seed: snapshot.seed } : {}),
      ...(snapshot.toolParams && typeof snapshot.toolParams === "object" ? { toolParams: snapshot.toolParams as CanvasNode["data"]["toolParams"] } : {}),
      ...(snapshotDuration !== undefined ? { durationSeconds: snapshotDuration } : {}),
    },
  };

  const res = await executeDispatchedCanvasJob(
    {
      initialJob: job,
      spec,
      node: effectiveNode,
      inputs: inputsFromSnapshot(snapshot),
      presetId: job.presetId || spec.defaultPresetId,
    },
    resolved,
  );
  return res.job ?? null;
}

// Hands the job to its provider adapter. Any thrown error fails the job and refunds it once.
export async function executeDispatchedCanvasJob(
  ctx: {
    initialJob: CanvasJob;
    spec: CanvasModelSpec;
    node: CanvasNode;
    inputs: ResolvedCanvasInputs;
    presetId: string;
  },
  resolved: CanvasExecutorDeps,
): Promise<SubmitCanvasNodeJobResult> {
  const { initialJob } = ctx;
  const clerkUserId = initialJob.clerkUserId;
  let dispatchStarted = false;

  try {
    if (initialJob.inputSnapshot?.reframeQuoteId) {
      const { checkReframeReferences } = await import('../reframe-snapshot');
      await checkReframeReferences(ctx.inputs.refImages, initialJob.inputSnapshot.referenceVersions, resolved.depth);
    }
    // A style-transfer node becomes the selected video model's existing job.
    const prepared = await retargetVideoStyleTransferJob(ctx, resolved);
    // Rewrite only the outgoing copy, after approval and before any video submission.
    const { spec, node, inputs } = prepared;
    const mode = node.data.videoPromptMode;
    let outgoing = inputs;
    if (mode && mode !== 'raw' && supportsVideoPromptMode(spec) && inputs.prompt?.trim() &&
        !initialJob.inputSnapshot?.finalizeDraftId) {
      const enhance = resolved.enhanceVideoPrompt ?? (await import('../../video-prompt-engine')).enhanceVideoPrompt;
      const prompt = await enhance({
        mode, spec, prompt: inputs.prompt,
        durationSeconds: node.data.durationSeconds,
        aspectRatio: node.data.aspectRatio ?? (/^\d+:\d+$/.test(prepared.presetId) ? prepared.presetId : undefined),
        startImageUrl: inputs.startImage, endImageUrl: inputs.endImage,
        referenceImageCount: inputs.refImages.length,
        hasVideo: Boolean(inputs.video || inputs.videos.length),
        hasAudio: Boolean(inputs.refAudio || inputs.audios?.length),
      });
      outgoing = { ...inputs, prompt };
    } else if (node.data.toolParams?.pixelReconcile === true && supportsVideoPromptMode(spec) && inputs.prompt?.trim() &&
        inputs.startImage && inputs.endImage && !initialJob.inputSnapshot?.finalizeDraftId) {
      const reconcile = resolved.reconcilePixelPrompt ?? (await import('../../video-prompt-engine')).reconcilePixelPrompt;
      outgoing = { ...inputs, prompt: await reconcile({ prompt: inputs.prompt, startImageUrl: inputs.startImage, endImageUrl: inputs.endImage }) };
    }
    dispatchStarted = true;
    return await dispatchAdapterFor(prepared.spec.provider).dispatch({
      ...prepared,
      inputs: outgoing,
      clerkUserId,
      canvasIdHex: initialJob.canvasId.toHexString(),
      jobIdHex: initialJob._id.toHexString(),
      resolved,
    });
  } catch (error) {
    const message = toErrorMessage(error, '模型執行失敗');
    // A transport interruption after dispatch is not a definitive provider rejection.
    if (dispatchStarted && ctx.spec.category === 'video' && initialJob.provider !== 'ffmpeg' &&
        (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name) ||
          /fetch failed|ECONNRESET|ETIMEDOUT|socket hang up|network error/i.test(message))) {
      const job: CanvasJob = { ...initialJob, status: 'running', dispatchPhase: 'uncertain', updatedAt: resolved.now() };
      await resolved.updateCanvasJob(job._id, clerkUserId, { $set: {
        status: job.status, dispatchPhase: job.dispatchPhase, updatedAt: job.updatedAt,
      } });
      return { ok: false, code: 'PROVIDER_ERROR', error: 'SUBMISSION_UNKNOWN', job };
    }
    const failedJob = await markJobFailed(initialJob, message, resolved);
    const creditUsd = await resolved.getUserCreditUsd(clerkUserId);
    return {
      ok: false,
      code: "PROVIDER_ERROR",
      error: message,
      job: failedJob,
      creditUsd,
    };
  }
}
