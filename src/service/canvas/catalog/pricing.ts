// Server-authoritative USD credit pricing for Interactive Node Canvas models.
// Uses integer-scaled arithmetic from `src/service/billing/usd.ts` to avoid floating-point drift.

import { HIGGSFIELD_KLING_4_5_USER_USD_PER_SECOND, KLING_DRAFT_USER_USD_PER_SECOND } from './higgsfield-models';
import { motionCostUsd, motionOutputType } from './motion-models';
import { MODEL_MARKUP } from "@/service/billing/pricing-policy";
import { gptImageUserUsd } from '@/service/argolink/image-models';
import { formatUsd, mulUsd, roundUsd4, addUsd } from "@/service/billing/usd";
import {
  CANVAS_HEYGEN_MAX_VIDEO_SECONDS,
  type CanvasModelSpec,
} from "@/model/canvas-model";
import {
  EXPLAINER_STILL_COST_USD,
  IMAGE_COST_USD,
  MIN_VIDEO_SECONDS,
  MAX_VIDEO_SECONDS,
  scroSwapCostUsd,
  talkingHeadVideoCostUsd,
  teleportCostUsd,
  VIDEO_COST_PER_SECOND_USD,
  videoCostUsd,
} from "@/service/credit-costs";
import {
  defaultOpenRouterImageResolution,
  defaultOpenRouterVideoResolution,
  openRouterImageUserUsd,
  openRouterVideoUserUsd,
} from "@/service/openrouter/media-price";
import {
  googleStudioImageUserUsd,
  googleStudioVideoUserUsd,
} from "@/service/google/studio-price";
import { minimaxCanvasBillingSlug } from "@/service/minimax/official-canvas";
import { argolinkVideoUserUsd } from "@/service/argolink/price";
import { autoCaptionsCostUsd } from "@/service/canvas/core/captions";
import { TALKING_HEAD_CLIP_MODEL_ID, talkingHeadClipCostUsd } from "@/service/canvas/core/talking-head-clip";
import { canvasTextUserRates, textTokenCostUsd } from "@/service/canvas/catalog/text-token-price";

// Minimum USD charge per Mentalok execution ($0.005).
export const CANVAS_MIN_CHARGE_USD = 0.005;
export const DEFAULT_CANVAS_MENTALOK_MARKUP = MODEL_MARKUP;
export { CANVAS_HEYGEN_MAX_VIDEO_SECONDS };
export const CANVAS_TTS_COST_USD = 0.02;

function explainerEstimateClips(durationSeconds: number): number {
  if (durationSeconds <= 15) return 3;
  if (durationSeconds <= 30) return 5;
  if (durationSeconds <= 45) return 7;
  return 9;
}

export function explainerEstimatedCostUsd(durationSeconds: number): number {
  const clamped = Math.min(60, Math.max(15, Math.round(durationSeconds || 30)));
  const clips = explainerEstimateClips(clamped);
  return addUsd(mulUsd(EXPLAINER_STILL_COST_USD, clips), mulUsd(VIDEO_COST_PER_SECOND_USD, clamped));
}

// Reads Mentalok pricing markup from `CANVAS_MENTALOK_MARKUP`, defaulting to the shared model markup.
export function canvasMentalokMarkup(
  envValue: string | undefined = process.env.CANVAS_MENTALOK_MARKUP,
): number {
  if (typeof envValue !== "string" || !envValue.trim()) {
    return DEFAULT_CANVAS_MENTALOK_MARKUP;
  }
  const parsed = Number(envValue.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_CANVAS_MENTALOK_MARKUP;
  }
  return parsed;
}

export type CanvasCostEstimateParams = {
  durationSeconds?: number;
  markup?: number;
  resolution?: string;
  referenceImages?: number;
  avatarTemplate?: unknown;
  toolParams?: { avatarTemplate?: unknown };
  // Text models only. Absent tokens mean the run has not happened yet, so the hold is $0.
  inputTokens?: number;
  outputTokens?: number;
  pricedAt?: Date;
};

function canvasVideoSeconds(spec: CanvasModelSpec, requested?: number): number {
  if (spec.provider === "openrouter" && spec.providerModelId === "black-forest-labs/flux-video-edit" && requested !== undefined && Number.isFinite(requested) && requested > 0) {
    return Math.ceil(requested);
  }
  const min = spec.minDurationSeconds ?? MIN_VIDEO_SECONDS;
  const max = spec.maxDurationSeconds ?? MAX_VIDEO_SECONDS;
  const fallback = spec.defaultDurationSeconds ?? min;
  const rounded = requested !== undefined && Number.isFinite(requested) ? Math.round(requested) : fallback;
  return Math.min(max, Math.max(min, rounded));
}

// Computes exact 4-decimal USD cost for executing one canvas model node.
export function estimateCanvasModelCostUsd(
  spec: CanvasModelSpec,
  params?: CanvasCostEstimateParams,
): number {
  if (spec.basePriceUsd === null) throw new Error('No approved catalog price');
  if (spec.provider === "ffmpeg") {
    return 0;
  }

  if (spec.provider === "scro") {
    const motion = motionOutputType(spec.id);
    if (motion) return motionCostUsd(motion, params?.resolution, params?.durationSeconds);
    const duration = params?.durationSeconds ?? spec.defaultDurationSeconds ?? MIN_VIDEO_SECONDS;
    switch (spec.id) {
      case "scro:tts":
        return CANVAS_TTS_COST_USD;
      case TALKING_HEAD_CLIP_MODEL_ID:
        return talkingHeadClipCostUsd({
          durationSeconds: duration,
          resolution: params?.resolution,
          referenceImages: params?.referenceImages,
          template: params?.avatarTemplate ?? params?.toolParams?.avatarTemplate,
        });
      case "scro:auto-captions":
      case "scro:clean-speech":
        return autoCaptionsCostUsd(duration);
      case "scro:explainer-frame":
        return EXPLAINER_STILL_COST_USD;
      case "scro:life":
      case "scro:poster":
      case "scro:character":
      case "scro:director-frame":
      // Sidebar estimate only. These tools bill the actual selected model.
      case "scro:depth-reframe":
      case "scro:sketch-to-image":
      case "scro:style-transfer":
        return IMAGE_COST_USD;
      case "scro:talking-head":
        return talkingHeadVideoCostUsd(duration);
      case "scro:explainer":
        return explainerEstimatedCostUsd(duration);
      case "scro:swap":
      case "scro:swap-render":
        return scroSwapCostUsd({ durationSeconds: duration, mediaKind: "video" });
      case "scro:teleport":
        return teleportCostUsd({ durationSeconds: duration });
      case "scro:teleport-render":
        // The scene image comes from a wired node, so no plate charge here.
        return mulUsd(
          VIDEO_COST_PER_SECOND_USD,
          Math.min(15, Math.max(2, Math.round(duration))),
        );
      default:
        return spec.basePriceUsd;
    }
  }

  if (spec.provider === "mentalok") {
    const markup =
      params?.markup !== undefined && Number.isFinite(params.markup) && params.markup > 0
        ? params.markup
        : canvasMentalokMarkup();
    const markedUp = roundUsd4(mulUsd(spec.basePriceUsd, markup));
    return Math.max(CANVAS_MIN_CHARGE_USD, markedUp);
  }

  // Prompt-only audio uses flat user prices; Seed Audio reserves its maximum until settlement.
  if (spec.category === "audio" && (spec.provider === "google" || spec.provider === "argolink")) {
    return spec.basePriceUsd;
  }

  if (spec.provider === "google" && spec.providerModelId) {
    if (spec.category === "image") {
      return googleStudioImageUserUsd(spec.providerModelId, {
        resolution: params?.resolution,
        referenceImages: params?.referenceImages,
      });
    }
    if (spec.category === "video") {
      return googleStudioVideoUserUsd(spec.providerModelId, {
        durationSeconds: canvasVideoSeconds(spec, params?.durationSeconds),
      });
    }
  }

  if (spec.provider === 'higgsfield' && spec.providerModelId === 'kling-video/v4.5-preview') {
    return mulUsd(params?.resolution === '480p' ? KLING_DRAFT_USER_USD_PER_SECOND : HIGGSFIELD_KLING_4_5_USER_USD_PER_SECOND, canvasVideoSeconds(spec, params?.durationSeconds));
  }

  // ArgoLink bills whole output seconds; reference stills and audio are free.
  if (spec.provider === 'argolink' && spec.category === 'image') {
    return gptImageUserUsd(spec.providerModelId, params?.resolution);
  }

  if (spec.provider === "argolink" && spec.category === "video") {
    return argolinkVideoUserUsd(spec.providerModelId, {
      durationSeconds: canvasVideoSeconds(spec, params?.durationSeconds),
    });
  }

  if ((spec.provider === "openrouter" || spec.provider === "minimax") && spec.providerModelId) {
    // Unpriced legacy nodes stay readable. Execution validates pricing separately.
    if (spec.provider === "openrouter" && spec.available === false && spec.basePriceUsd === 0) return 0;
    const pricedId = spec.provider === "minimax"
      ? minimaxCanvasBillingSlug(spec.providerModelId)
      : spec.providerModelId;
    if (spec.category === "image") {
      return openRouterImageUserUsd(pricedId, {
        resolution: params?.resolution || defaultOpenRouterImageResolution(pricedId),
        referenceImages: params?.referenceImages,
      });
    }
    if (spec.category === "video") {
      return openRouterVideoUserUsd(pricedId, {
        durationSeconds: canvasVideoSeconds(spec, params?.durationSeconds),
        resolution: params?.resolution || defaultOpenRouterVideoResolution(pricedId),
        referenceImages: params?.referenceImages,
      });
    }
  }

  // Text models bill the measured input and output tokens. Before the run, the hold is $0.
  if (spec.category === "text") {
    if (params?.inputTokens === undefined && params?.outputTokens === undefined) return 0;
    return textTokenCostUsd(canvasTextUserRates(spec.id, params?.pricedAt), {
      inputTokens: params?.inputTokens ?? 0,
      outputTokens: params?.outputTokens ?? 0,
    });
  }

  if (spec.category === "image") {
    return IMAGE_COST_USD;
  }

  const duration = params?.durationSeconds ?? spec.defaultDurationSeconds ?? MIN_VIDEO_SECONDS;
  return videoCostUsd(duration);
}

// Convenience formatter for displaying a canvas model's estimated USD price in UI labels.
export function formatCanvasModelCostUsd(
  spec: CanvasModelSpec,
  params?: CanvasCostEstimateParams,
): string {
  return spec.basePriceUsd === null ? '—' : formatUsd(estimateCanvasModelCostUsd(spec, params));
}
