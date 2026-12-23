import { mulUsd } from '@/service/billing/usd';
import { MODEL_MARKUP } from '@/service/billing/pricing-policy';

// Match the actual bounded, edge-padded upload, not untrusted client dimensions.
export function normalEstimationCostUsd(width: number, height: number): number {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) throw Error('Invalid normal dimensions');
  const scale = Math.min(1, 2048 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const paddedWidth = Math.ceil(Math.max(w, h / 16) / 16) * 16;
  const paddedHeight = Math.ceil(Math.max(h, w / 16) / 16) * 16;
  return mulUsd(Math.ceil(paddedWidth * paddedHeight / 1_000_000) * 0.01, MODEL_MARKUP);
}

// Both single-photo tools share source versioning and generation history.
export const DEPTH_ESTIMATION_MODEL_ID = 'scro:depth-estimation';
export const NORMAL_ESTIMATION_MODEL_ID = 'scro:normal-estimation';
export function isImageEstimation(id?: string) {
  return id === DEPTH_ESTIMATION_MODEL_ID || id === NORMAL_ESTIMATION_MODEL_ID;
}
