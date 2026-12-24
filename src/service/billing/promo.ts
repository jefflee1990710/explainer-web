import { PACK_CREDIT_BONUS_PERCENT } from "./pricing-policy";
import { roundUsd4 } from "@/service/billing/usd";

// Retired promo environment variables must not reactivate pack bonuses.
export function adhocBonusPercent() {
  return PACK_CREDIT_BONUS_PERCENT;
}

export function packCreditUsdWithBonus(baseCreditUsd: number, percent: number): number {
  if (!Number.isFinite(baseCreditUsd) || baseCreditUsd <= 0) return 0;
  if (!Number.isFinite(percent) || percent <= 0) return roundUsd4(baseCreditUsd);
  return roundUsd4((baseCreditUsd * (100 + percent)) / 100);
}

// Pending Stripe sessions may include a previously promised whole-percent bonus (1–100%).
export function checkoutPackCreditUsd(baseUsd: number, quotedUsd?: string): number {
  const amount = Number(quotedUsd);
  const bonus = Math.round((amount / baseUsd - 1) * 100);
  return bonus >= 1 && bonus <= 100 && amount === packCreditUsdWithBonus(baseUsd, bonus)
    ? amount
    : baseUsd;
}
