// Shared synchronous audio dispatch: store permanent audio before completing the job.
import { mulUsd } from '@/service/billing/usd';
import { SEED_AUDIO_MAX_SECONDS, SEED_AUDIO_USD_PER_SECOND } from '@/service/canvas/catalog/audio-models';
import { completedResult } from '@/service/canvas/execution/providers/shared';
import type { CanvasDispatchContext } from '@/service/canvas/execution/providers/types';

export function validateAudioPrompt(prompt: string | undefined, maxLength?: number) {
  if (!prompt?.trim()) return { ok: false as const, reason: '請先輸入音訊提示詞' };
  if (maxLength && prompt.trim().length > maxLength) {
    return { ok: false as const, reason: `音訊提示詞最多 ${maxLength} 個字元` };
  }
  return { ok: true as const };
}

export async function dispatchSyncAudio(ctx: CanvasDispatchContext) {
  const { spec, inputs, resolved } = ctx;
  const check = validateAudioPrompt(inputs.prompt, spec.provider === 'argolink' ? 3000 : undefined);
  if (!check.ok) throw new Error(check.reason);
  const generate = spec.provider === 'google'
    ? resolved.generateGoogleStudioMusic
    : resolved.generateArgolinkAudio;
  if (!generate || !resolved.persistAudio) throw new Error('音訊生成服務尚未設定');
  const result = await generate({ model: spec.providerModelId, prompt: inputs.prompt!.trim() });
  const extension = result.mimeType === 'audio/wav' ? 'wav' : 'mp3';
  const outputUrl = await resolved.persistAudio(
    result.data,
    `canvas/${ctx.clerkUserId}/${ctx.jobIdHex}.${extension}`,
    result.mimeType,
  );
  let initialJob = ctx.initialJob;
  if (spec.provider === 'argolink') {
    // Reserve the documented maximum up front, then refund unused seconds atomically.
    const seconds = result.billedSeconds;
    if (!seconds || !Number.isFinite(seconds) || seconds < 0 || seconds > SEED_AUDIO_MAX_SECONDS) throw new Error('無法確認音訊計費秒數');
    const chargedUsd = mulUsd(SEED_AUDIO_USD_PER_SECOND, Math.ceil(seconds));
    if (!resolved.settleCanvasAudioCharge) throw new Error('音訊費用結算服務尚未設定');
    const spendEventKey = await resolved.settleCanvasAudioCharge(initialJob, chargedUsd);
    initialJob = { ...initialJob, chargedUsd, spendEventKey };
  }
  return completedResult({ ...ctx, initialJob }, {
    outputUrl,
    outputKind: 'audio',
  });
}
