import { CREDIT_PACKS } from "@/service/billing/packs";

import { CANVAS_TOPUP_PACK_IDS } from '@/model/canvas-payment';

export { CANVAS_TOPUP_PACK_IDS };
export type CanvasTopupPackId = (typeof CANVAS_TOPUP_PACK_IDS)[number];

// Smallest listed pack that covers the shortfall; otherwise the largest canvas pack.
export function pickCanvasTopupPack(requiredUsd?: number, availableUsd?: number): CanvasTopupPackId {
  const required = typeof requiredUsd === "number" && Number.isFinite(requiredUsd) ? requiredUsd : 0;
  const available = typeof availableUsd === "number" && Number.isFinite(availableUsd) ? availableUsd : 0;
  const shortfall = Math.max(0, required - available);
  return CANVAS_TOPUP_PACK_IDS.find((id) => CREDIT_PACKS[id].creditUsd >= shortfall) ?? "pack100";
}

export function canvasTopupPaidHint(isZh: boolean) {
  return isZh ? "額度已加上。請再按 Run 或 Run Flow。" : "Credits added. Click Run or Run Flow again.";
}
