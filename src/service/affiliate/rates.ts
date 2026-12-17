import type { AffiliateTier } from "@/model/affiliate";
import { AFFILIATE_BUY_RATES } from "@/service/billing/pricing-policy";

// Historical reversals use the original ledger rate.
export const BUY_RATES: Readonly<Record<AffiliateTier, number>> = AFFILIATE_BUY_RATES;

export const CONSUME_RATES: Readonly<Record<AffiliateTier, number>> = { 1: 0, 2: 0, 3: 0 };

export const AFFILIATE_TIERS: AffiliateTier[] = [1, 2, 3];

export const PAYOUT_MIN_CENTS = 5000; // $50

export const REFERRAL_COOKIE = "explainer_ref";
export const REFERRAL_COOKIE_DAYS = 90;

export function buyRate(tier: AffiliateTier) {
  return BUY_RATES[tier];
}

export function consumeRate(tier: AffiliateTier) {
  return CONSUME_RATES[tier];
}

export function maxStackPct() {
  const buy = AFFILIATE_TIERS.reduce((sum, t) => sum + BUY_RATES[t], 0);
  const consume = AFFILIATE_TIERS.reduce((sum, t) => sum + CONSUME_RATES[t], 0);
  return Math.round((buy + consume) * 1000) / 10;
}

export function commissionCents(baseCents: number, rate: number) {
  if (baseCents <= 0 || rate <= 0) return 0;
  return Math.floor(baseCents * rate);
}
