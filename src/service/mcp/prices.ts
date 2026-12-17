import { roundUsd4 } from "@/service/billing/usd";
import { EXPLAINER_STILL_COST_USD, FRAME_COST_USD } from "@/service/credit-costs";

// MCP quotes must retain fractional cents so clients can reproduce wallet charges.
export function formatUsd(amount: number) {
  return `$${roundUsd4(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
}

export function formatUsdRate(amount: number) {
  return `${formatUsd(amount)}/s`;
}

export const storyboardRates = `${formatUsd(FRAME_COST_USD)} per standard still or ${formatUsd(EXPLAINER_STILL_COST_USD)} per Nano Banana 1K diagram still`;
