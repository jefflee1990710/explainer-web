import { MODEL_MARKUP } from "@/service/billing/pricing-policy";
// MAGI-2 from https://argolink.io/en/models/magi-2 on 2026-11-27: $0.068 per output second at 1080p.
// Reference images and audio are free; failed jobs are not charged by ArgoLink.

import { mulUsd } from "@/service/billing/usd";
import { ARGOLINK_KLING_4_5, kling45DurationSeconds, ARGOLINK_MAGI_2, ARGOLINK_MUSE_2, magi2DurationSeconds } from "@/service/argolink/client";

export const ARGOLINK_PRICE_MARKUP = MODEL_MARKUP;

// Provider USD per output second.
const PROVIDER_USD_PER_SECOND: Record<string, number> = {
  [ARGOLINK_MAGI_2]: 0.068,
  [ARGOLINK_MUSE_2]: 0.00756,
  // Full 1080p render rate, verified 2026-12-16 on ArgoLink's model page.
  [ARGOLINK_KLING_4_5]: 0.1576,
};

export function argolinkVideoUserUsdPerSecond(modelId: string): number {
  const bare = modelId.replace(/^argolink:/, "");
  if (!Object.hasOwn(PROVIDER_USD_PER_SECOND, bare)) throw new Error(`ArgoLink ${bare} has no verified video price`);
  return mulUsd(PROVIDER_USD_PER_SECOND[bare], ARGOLINK_PRICE_MARKUP);
}

// Clamp to each model's whole-second output range before quoting.
export function argolinkVideoUserUsd(modelId: string, options?: { durationSeconds?: number }): number {
  const seconds = modelId.replace(/^argolink:/, "") === ARGOLINK_KLING_4_5
    ? kling45DurationSeconds(options?.durationSeconds)
    : magi2DurationSeconds(options?.durationSeconds);
  // Muse's sub-cent rate needs rounding only after multiplying by duration.
  if (modelId.replace(/^argolink:/, '') === ARGOLINK_MUSE_2) return mulUsd(PROVIDER_USD_PER_SECOND[ARGOLINK_MUSE_2], ARGOLINK_PRICE_MARKUP * seconds);
  return mulUsd(argolinkVideoUserUsdPerSecond(modelId), seconds);
}
