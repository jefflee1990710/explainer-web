import { isImageEstimation } from '../../core/image-estimation';
import type { CanvasNode } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import type { ResolvedCanvasInputs } from '@/service/canvas/core/graph/inputs';
import { VIDEO_STYLE_TRANSFER_MODEL_ID } from '@/service/canvas/catalog/video-style-transfer';
import { estimateCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';
import { planVideoStyleTransfer } from '../video-style-transfer';
import { isOpenRouterHeyGenAvatarModel } from '@/service/openrouter/generate';
import {
  TALKING_HEAD_CLIP_MODEL_ID,
  estimateTalkingHeadClipSeconds,
  talkingHeadClipMaxSeconds,
} from '@/service/canvas/core/talking-head-clip';
import { probeRemoteDurationSec } from '../caption-transcribe';
import { canvasProviderAdapter } from '../providers';
import type { CanvasExecutorDeps, SubmitCanvasNodeJobResult } from './deps';
import { GPU_FEATURES_CLOSED_ERROR, isGpuCanvasModelId } from '@/service/comfy/gpu-features';

type QuoteRequest = {
  node: CanvasNode;
  spec: CanvasModelSpec;
  activeSpec: CanvasModelSpec;
  inputs: ResolvedCanvasInputs;
  activeInputs: ResolvedCanvasInputs;
  catalog: CanvasModelSpec[];
  clerkUserId: string;
  frameCostUsd?: number;
};

type QuoteResult = Extract<SubmitCanvasNodeJobResult, { ok: false }> |
  { ok: true; costUsd: number; resolvedDurationSeconds?: number };

// Preview and submission share the exact duration and charge model, without creating a job.
export async function prepareCanvasQuote(request: QuoteRequest, resolved: CanvasExecutorDeps): Promise<QuoteResult> {
  const { node, spec, activeSpec, inputs, activeInputs, catalog, clerkUserId, frameCostUsd } = request;
  const preset = node.data.toolParams?.durationPreset;
  const durationPresetSec = preset === '15s' || preset === '30s' || preset === '45s' || preset === '60s'
    ? Number.parseInt(preset, 10) : undefined;
  let resolvedDurationSeconds = spec.id === 'scro:explainer'
    ? durationPresetSec ?? node.data.durationSeconds : node.data.durationSeconds ?? durationPresetSec;

  if (spec.provider === 'higgsfield') resolvedDurationSeconds = node.data.durationSeconds ?? spec.defaultDurationSeconds ?? 5;
  const isHeyGen = spec.provider === 'openrouter' && isOpenRouterHeyGenAvatarModel(spec.providerModelId);
  if (spec.id === TALKING_HEAD_CLIP_MODEL_ID && inputs.prompt?.trim()) {
    const template = node.data.toolParams?.avatarTemplate;
    const estimated = estimateTalkingHeadClipSeconds(inputs.prompt);
    if (template === 'walk' && estimated > talkingHeadClipMaxSeconds('walk')) {
      return { ok: false, code: 'INVALID_INPUTS', error: 'Walk & Talk 講稿最長 30 秒' };
    }
    resolvedDurationSeconds = Math.min(estimated, talkingHeadClipMaxSeconds(template));
  }
  if (spec.id === 'scro:talking-head' || isHeyGen) {
    if (inputs.refAudio) {
      const probed = await resolved.probeAudioDurationSec?.(inputs.refAudio).catch(() => null);
      if (!probed || !Number.isFinite(probed) || probed <= 0 || probed > 120) {
        return { ok: false, code: 'INVALID_INPUTS', error: '請上傳可讀取且不超過 120 秒的音訊' };
      }
      resolvedDurationSeconds = Math.max(5, Math.ceil(probed));
    } else if (!isHeyGen && resolvedDurationSeconds === undefined && inputs.prompt?.trim()) {
      const text = inputs.prompt.trim();
      const cjkChars = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
      const latinWords = text.replace(/[\u4e00-\u9fff]/g, ' ').trim().split(/\s+/).filter(Boolean).length;
      resolvedDurationSeconds = Math.min(120, Math.max(5, Math.ceil(cjkChars / 4 + latinWords / 2.5)));
    }
  }
  if (spec.provider === 'google' && spec.category === 'video' && inputs.startImage && inputs.endImage) {
    resolvedDurationSeconds = Math.min(resolvedDurationSeconds ?? 10, 10);
  }
  if ((spec.id === 'scro:auto-captions' || spec.id === 'scro:clean-speech') && inputs.video) {
    const probed = await probeRemoteDurationSec(inputs.video).catch(() => null);
    resolvedDurationSeconds = probed && probed > 0 ? probed : resolvedDurationSeconds ?? 10;
  }

  // Video style transfer changes the billing model but keeps the dispatch adapter.
  let chargeSpec = activeSpec;
  if (spec.id === 'scro:depth-reframe' && (activeSpec.category !== 'image' || activeInputs.refImages.length < 2)) {
    return { ok: false, code: 'INVALID_INPUTS', error: '請在編輯器選擇圖片模型並建立取景快照。' };
  }
  if (spec.id === VIDEO_STYLE_TRANSFER_MODEL_ID) {
    const planned = planVideoStyleTransfer({ node, videoUrl: inputs.video, catalog });
    if (!planned.ok) {
      return { ok: false, code: 'INVALID_INPUTS', error: planned.reason, missingRequiredFields: planned.missing,
        creditUsd: await resolved.getUserCreditUsd(clerkUserId) };
    }
    chargeSpec = planned.plan.model;
    const error = canvasProviderAdapter(chargeSpec.provider)?.credentialError?.(chargeSpec, resolved);
    if (error) return { ok: false, code: 'PROVIDER_UNAVAILABLE', error, creditUsd: await resolved.getUserCreditUsd(clerkUserId) };
    resolvedDurationSeconds = planned.plan.durationSeconds;
  }
  // FLUX preserves the full source clip; the slider is not a billing authority.
  if (chargeSpec.provider === 'openrouter' && chargeSpec.providerModelId === 'black-forest-labs/flux-video-edit') {
    const seconds = activeInputs.video ? await resolved.probeVideoDurationSec?.(activeInputs.video).catch(() => null) : null;
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
      return { ok: false, code: 'INVALID_INPUTS', error: '無法讀取來源影片長度，請重新上傳影片後重試' };
    }
    resolvedDurationSeconds = Math.ceil(seconds);
  }
  if (chargeSpec.basePriceUsd === null || (isImageEstimation(chargeSpec.id) &&
      (chargeSpec.available !== true || chargeSpec.runtimeStatus === 'unavailable' || !(chargeSpec.basePriceUsd > 0)))) {
    return { ok: false, code: 'PROVIDER_UNAVAILABLE', error: '模型尚未核價。' };
  }
  if (isGpuCanvasModelId(chargeSpec.id) && (chargeSpec.available !== true || chargeSpec.runtimeStatus === 'unavailable')) {
    return { ok: false, code: 'PROVIDER_UNAVAILABLE', error: GPU_FEATURES_CLOSED_ERROR };
  }
  const costUsd = frameCostUsd ?? estimateCanvasModelCostUsd(chargeSpec, {
    durationSeconds: resolvedDurationSeconds, resolution: node.data.resolution,
    referenceImages: spec.id === TALKING_HEAD_CLIP_MODEL_ID
      ? Number(Boolean(activeInputs.startImage)) + Number(Boolean(activeInputs.image))
      : activeInputs.refImages.length,
    avatarTemplate: node.data.toolParams?.avatarTemplate,
  });
  if (!Number.isFinite(costUsd) || costUsd < 0) return { ok: false, code: 'PROVIDER_UNAVAILABLE', error: '模型報價無效。' };
  return { ok: true, costUsd, resolvedDurationSeconds };
}
