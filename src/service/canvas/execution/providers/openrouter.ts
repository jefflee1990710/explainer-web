// OpenRouter: synchronous images and async videos polled through GET /api/v1/videos/{id}.

import { argolinkSeedModel } from "@/service/argolink/seed-media";
import { avatarLevel } from '@/service/canvas/core/avatar-motion';
import { isOpenRouterHeyGenAvatarModel, OPENROUTER_VIDEOS_URL } from "@/service/openrouter/generate";
import {
  dispatchSyncImage,
  pollGenerationStatus,
  providerVideoInput,
  settleVideoSubmitResponse,
} from "@/service/canvas/execution/providers/shared";
import type { CanvasProviderAdapter } from "@/service/canvas/execution/providers/types";

const LABEL = "OpenRouter";

export const openRouterProvider: CanvasProviderAdapter = {
  provider: "openrouter",
  presetFromCatalog: false,
  credentialError: (spec, resolved) =>
    spec.category === "video" && argolinkSeedModel(spec.providerModelId)
      ? resolved.hasArgolinkKey() ? undefined : "ArgoLink 尚未設定 API Key（ARGOLINK_API_KEY）。"
      : resolved.hasOpenRouterKey()
        ? undefined
        : "OpenRouter 尚未設定 API Key（OPENROUTER_API_KEY），暫時無法執行此模型。",
  dispatch: async (ctx) => {
    if (ctx.spec.category === "image") {
      return dispatchSyncImage(ctx, LABEL, (input) => ctx.resolved.submitOpenRouterImage({
        ...input,
        // Preserve every Seedream ratio selected in the model catalog.
        ...(argolinkSeedModel(ctx.spec.providerModelId)
          ? { aspectRatio: ctx.node.data.aspectRatio ?? ctx.node.data.presetId ?? input.aspectRatio }
          : {}),
      }));
    }
    const input = providerVideoInput(ctx);
    const response = await ctx.resolved.submitOpenRouterCanvasVideo({
      ...input,
      ...(isOpenRouterHeyGenAvatarModel(input.model) && {
        expressiveness: avatarLevel(input.model, input.prompt?.trim() && ctx.node.data.toolParams?.avatarTemplate,
          ctx.node.data.toolParams?.expressiveness),
        recordAvatarRequest: async (avatarRequest: Record<string, unknown>) => {
          const job = ctx.initialJob;
          const inputSnapshot = { ...job.inputSnapshot, avatarRequest };
          await ctx.resolved.updateCanvasJob(job._id, job.clerkUserId, { $set: { inputSnapshot } });
          job.inputSnapshot = inputSnapshot;
        },
      }),
      // Seedance supports six fixed ratios in text/reference mode.
      ...(argolinkSeedModel(ctx.spec.providerModelId)
        ? { aspectRatio: ctx.node.data.aspectRatio ?? ctx.node.data.presetId ?? input.aspectRatio }
        : {}),
    });
    return settleVideoSubmitResponse(ctx, LABEL, response);
  },
  poll: async (job, resolved) => {
    const statusUrl =
      job.statusUrl ||
      (job.externalJobId
        ? `${OPENROUTER_VIDEOS_URL}/${encodeURIComponent(job.externalJobId)}`
        : undefined);
    if (!statusUrl) return job;
    return pollGenerationStatus(job, resolved, {
      label: LABEL,
      fetchStatus: () => resolved.fetchOpenRouterStatus(statusUrl),
      outputUrl: (remote) => remote.video?.url || remote.images?.[0]?.url,
      missingOutputMessage: "OpenRouter 任務已完成但未回傳輸出檔案",
    });
  },
};
