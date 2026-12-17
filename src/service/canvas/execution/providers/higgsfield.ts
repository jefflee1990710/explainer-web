import { higgsfieldCanvasStatusUrl, higgsfieldCanvasVideoRequest, type HiggsfieldCanvasVideoInput } from "@/service/higgsfield/canvas-video";
import { pollGenerationStatus, settleVideoSubmitResponse } from "@/service/canvas/execution/providers/shared";
import type { CanvasProviderAdapter } from "@/service/canvas/execution/providers/types";
import type { CanvasModelSpec } from "@/model/canvas-model";
import type { CanvasNode } from "@/model/canvas";
import type { ResolvedCanvasInputs } from "@/service/canvas/core/graph";

function videoInput(spec: CanvasModelSpec, node: CanvasNode, inputs: ResolvedCanvasInputs): HiggsfieldCanvasVideoInput {
  return {
    model: spec.providerModelId,
    prompt: inputs.prompt,
    aspectRatio: node.data.aspectRatio ?? node.data.presetId,
    durationSeconds: node.data.durationSeconds ?? spec.defaultDurationSeconds ?? 5,
    resolution: node.data.resolution,
    startImageUrl: inputs.startImage,
    endImageUrl: inputs.endImage,
    referenceImageUrls: inputs.refImages,
    videoUrl: inputs.video ?? inputs.videos?.[0],
    audioUrl: inputs.refAudio ?? inputs.audios?.[0],
  };
}

export const higgsfieldProvider: CanvasProviderAdapter = {
  provider: "higgsfield",
  presetFromCatalog: false,
  credentialError: (_spec, resolved) => resolved.hasHiggsfieldKey?.()
    ? undefined
    : "Higgsfield 尚未設定 API Key（HF_CREDENTIALS 或 HF_API_KEY_ID / HF_API_KEY_SECRET）。",
  validateInputs: (spec, node, inputs) => {
    try {
      higgsfieldCanvasVideoRequest(videoInput(spec, node, inputs));
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : "無效的 Higgsfield 影片輸入" };
    }
  },
  dispatch: async (ctx) => {
    if (!ctx.resolved.submitHiggsfieldCanvasVideo) throw new Error("Higgsfield 影片提交服務尚未設定");
    // The source request ID is set only by the server-side finalization path.
    const draftId = ctx.initialJob?.inputSnapshot?.finalizeDraftId;
    const request = typeof draftId === 'string'
      ? { model: ctx.spec.providerModelId, finalizeDraftId: draftId }
      : videoInput(ctx.spec, ctx.node, ctx.inputs);
    const response = await ctx.resolved.submitHiggsfieldCanvasVideo(request, undefined, ctx.jobIdHex);
    return settleVideoSubmitResponse(ctx, "Higgsfield", response);
  },
  poll: async (job, resolved) => {
    const statusUrl = job.statusUrl || (job.externalJobId ? higgsfieldCanvasStatusUrl(job.externalJobId) : undefined);
    if (!statusUrl || !resolved.fetchHiggsfieldCanvasVideo) return job;
    return pollGenerationStatus(job, resolved, {
      label: "Higgsfield",
      fetchStatus: () => resolved.fetchHiggsfieldCanvasVideo!(statusUrl),
      outputUrl: (remote) => remote.video?.url,
      missingOutputMessage: "Higgsfield 任務已完成但未回傳影片",
    });
  },
};
