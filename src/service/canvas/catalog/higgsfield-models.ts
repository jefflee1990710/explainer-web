import type { CanvasModelSpec } from '@/model/canvas-model';
import { MODEL_MARKUP } from '@/service/billing/pricing-policy';
import { mulUsd } from '@/service/billing/usd';
import { endImagePort, promptPort, startImagePort, videoOutput } from './ports';

// Full renders only; Higgsfield bills draft generation and finalization separately.
export const HIGGSFIELD_KLING_4_5_SUPPLIER_USD_PER_SECOND = 0.197;
export const HIGGSFIELD_KLING_4_5_USER_USD_PER_SECOND = mulUsd(HIGGSFIELD_KLING_4_5_SUPPLIER_USD_PER_SECOND, MODEL_MARKUP);
export const HIGGSFIELD_KLING_45_ID = 'higgsfield:kling-video/v4.5-preview';
export const HIGGSFIELD_STATIC_MODELS: CanvasModelSpec[] = [{
  id: HIGGSFIELD_KLING_45_ID,
  provider: 'higgsfield',
  providerModelId: 'kling-video/v4.5-preview',
  name: 'Kling 4.5 Preview',
  category: 'video',
  inputs: [promptPort(true), startImagePort(), endImagePort()],
  output: videoOutput(),
  presets: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
  defaultPresetId: '16:9',
  basePriceUsd: mulUsd(HIGGSFIELD_KLING_4_5_USER_USD_PER_SECOND, 5),
  defaultDurationSeconds: 5,
  minDurationSeconds: 3,
  maxDurationSeconds: 45,
  supportsDuration: true,
  supportsAspectRatio: true,
  available: true,
  agentHint: 'Kling 4.5 Preview via Higgsfield: full 1080p, 3–45 whole seconds. Text-to-video or optional startImage/endImage; endImage requires startImage. With a first frame, dimensions follow that image. No reference assets or draft/finalize controls.',
}];
