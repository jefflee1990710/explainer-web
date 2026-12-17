// Shared by browser quotes and server debits. Provider catalogs own raw USD rates.
export const MODEL_MARKUP = 1.8;
const VARIABLE_COST_MARKUP = 2;
const SEEDREAM_CATALOG_MARKUP = 1.5;

export function mediaMarkup(id: string): number {
  // Keep the existing OpenRouter-based list price on both Seedream routes.
  if (id.startsWith("bytedance-seed/seedream-")) return SEEDREAM_CATALOG_MARKUP;
  // Token volume varies with frame geometry and input video. Verified 2026-12-17.
  switch (id) {
    case "bytedance/seedance-2.0":
    case "bytedance/seedance-2.0-fast":
    case "bytedance/seedance-2.0-mini":
    case "bytedance/seedance-2.5":
    case "bytedance/seedance-2.5-flash":
      return VARIABLE_COST_MARKUP;
    default:
      return MODEL_MARKUP;
  }
}

// Shares of actual cash paid, in referral order. No commission on usage.
export const AFFILIATE_BUY_RATES = { 1: 0.04, 2: 0.0075, 3: 0.0025 } as const;
export const SIGNUP_PAY_PERCENT = 85;
export const MONTHLY_CREDIT_BONUS_PERCENT = 10;
export const PACK_CREDIT_BONUS_PERCENT = 5;
