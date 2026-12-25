// ArgoLink video specs for Canvas (ARGOLINK_API_KEY). MAGI-2 takes no start/end frame:
// image-to-video works by wiring stills into refImages, and a voice or beat into refAudio.

import type { CanvasModelSpec } from "@/model/canvas-model";
import { GPT_IMAGES, GPT_IMAGE_LIMIT, GPT_IMAGE_SIZES, gptImageUserUsd } from '@/service/argolink/image-models';
import { imageOutput, endImagePort, startImagePort, promptPort, refAudioPort, refImagesPort, videoOutput, videoPort } from "@/service/canvas/catalog/ports";
import { ARGOLINK_KLING_4_5, KLING_4_5_LIMITS, KLING_4_5_RATIOS, ARGOLINK_MAGI_2, MAGI_2_LIMITS, MAGI_2_RATIOS } from "@/service/argolink/client";
import { argolinkVideoUserUsd } from "@/service/argolink/price";

export const MAGI_2_CANVAS_MODEL_ID = `argolink:${ARGOLINK_MAGI_2}`;

export const KLING_4_5_CANVAS_MODEL_ID = `argolink:${ARGOLINK_KLING_4_5}`;

// Preserve the original contract only for jobs already charged on ArgoLink.
export const LEGACY_ARGOLINK_KLING_JOB_SPEC: CanvasModelSpec = {
    id: KLING_4_5_CANVAS_MODEL_ID,
    provider: "argolink",
    providerModelId: ARGOLINK_KLING_4_5,
    name: "Kling 4.5 Preview",
    category: "video",
    inputs: [promptPort(true), startImagePort(), endImagePort()],
    output: videoOutput(),
    presets: [...KLING_4_5_RATIOS],
    defaultPresetId: "16:9",
    basePriceUsd: argolinkVideoUserUsd(ARGOLINK_KLING_4_5),
    ...KLING_4_5_LIMITS,
    supportsDuration: true,
    supportsAspectRatio: true,
    available: true,
    agentHint: "Kling 4.5 Preview via ArgoLink: 1080p, 4–45 whole seconds, generated soundtrack. Text-to-video or optional startImage/endImage; endImage requires startImage. No reference images/video/audio. Fixed aspect ratio crops frames. Draft/upgrade mode is not exposed.",
};

export const ARGOLINK_STATIC_MODELS: CanvasModelSpec[] = [
  ...GPT_IMAGES.map(({ id, name }): CanvasModelSpec => ({
    id: `argolink:${id}`, provider: 'argolink', providerModelId: id, name, category: 'image',
    inputs: [promptPort(true), refImagesPort(GPT_IMAGE_LIMIT)], output: imageOutput(),
    presets: Object.keys(GPT_IMAGE_SIZES), defaultPresetId: '16:9',
    supportsResolution: true, supportsAspectRatio: true, available: true,
    basePriceUsd: gptImageUserUsd(id),
    agentHint: `${name} via ArgoLink: text-to-image or edit up to 16 ordered reference images. One output, 1K/2K/4K, auto quality.`,
  })),
  {
    id: MAGI_2_CANVAS_MODEL_ID,
    provider: "argolink",
    providerModelId: ARGOLINK_MAGI_2,
    name: "Sand AI MAGI-2",
    category: "video",
    inputs: [
      promptPort(true),
      refImagesPort(MAGI_2_LIMITS.maxReferenceImages),
      videoPort(false),
      refAudioPort(false),
    ],
    output: videoOutput(),
    presets: [...MAGI_2_RATIOS],
    defaultPresetId: "16:9",
    basePriceUsd: argolinkVideoUserUsd(ARGOLINK_MAGI_2),
    defaultDurationSeconds: MAGI_2_LIMITS.defaultDurationSeconds,
    minDurationSeconds: MAGI_2_LIMITS.minDurationSeconds,
    maxDurationSeconds: MAGI_2_LIMITS.maxDurationSeconds,
    supportsAspectRatio: true,
    available: true,
    agentHint:
      "Sand AI MAGI-2 via ArgoLink: 1080p, 4-30s, native sound. No start or end frame. Wire up to 10 stills into refImages (image-to-video), one motion clip into video, and an optional voice or beat into refAudio.",
  },
];
