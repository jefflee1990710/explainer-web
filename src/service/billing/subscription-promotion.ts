import type Stripe from 'stripe';
import type { PlanId } from '@/model/subscription';
import { PLAN_IDS, PLANS } from './plans';

export type PromotionSelection = { code: string; id: string; amount: number };
export type PromotionQuote = {
  code: string;
  id: string;
  duration: Stripe.Coupon['duration'];
  months: number | null;
  // USD cents before tax, separate from the monthly credit entitlement.
  amounts: Partial<Record<PlanId, number>>;
};

export async function quotePromotion(
  stripe: Stripe, raw: string, prices: Partial<Record<PlanId, string>>, customer?: string,
): Promise<PromotionQuote | null> {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 128) return null;
  const code = raw.trim();
  const { data } = await stripe.promotionCodes.list({
    code, active: true, limit: 100, expand: ['data.promotion.coupon'],
  });
  // The same public code can be assigned to multiple individual customers.
  const promo = data.find(p => {
    const owner = typeof p.customer === 'string' ? p.customer : p.customer?.id;
    return p.active && !p.customer_account && (!owner || owner === customer)
      && p.code.toLowerCase() === code.toLowerCase();
  });
  if (!promo || (promo.expires_at && promo.expires_at <= Date.now() / 1000)
    || (promo.max_redemptions && promo.times_redeemed >= promo.max_redemptions)) return null;
  const coupon = promo.promotion.coupon;
  if (!coupon || typeof coupon === 'string' || !coupon.valid) return null;
  const amounts: PromotionQuote['amounts'] = {};
  const min = promo.restrictions.minimum_amount_currency === 'usd' ? promo.restrictions.minimum_amount : 0;
  await Promise.all(PLAN_IDS.map(async plan => {
    const price = prices[plan];
    const list = PLANS[plan].amountUsd * 100;
    if (!price || list < (min ?? 0)) return;
    try {
      // Stripe handles product scope, percentage rounding and fixed-amount coupons.
      const invoice = await stripe.invoices.createPreview({
        ...(customer ? { customer } : { customer_details: { tax_exempt: 'none' as const } }),
        subscription_details: { items: [{ price, quantity: 1 }] },
        discounts: [{ promotion_code: promo.id }],
      });
      const off = invoice.total_discount_amounts?.reduce((sum, d) => sum + d.amount, 0) ?? 0;
      if (invoice.currency === 'usd' && invoice.subtotal === list && off > 0 && off <= list) amounts[plan] = list - off;
    } catch (error) {
      // Restricted promotions may apply to only a subset of prices.
      if ((error as {type?: string})?.type !== 'StripeInvalidRequestError') throw error;
    }
  }));
  return Object.keys(amounts).length ? {
    code: promo.code, id: promo.id, duration: coupon.duration, months: coupon.duration_in_months ?? null, amounts,
  } : null;
}

export async function checkoutPromotion(stripe: Stripe, selection: PromotionSelection, plan: PlanId, price: string, customer: string) {
  if (!selection || typeof selection.id !== 'string' || !Number.isInteger(selection.amount)) return null;
  const quote = await quotePromotion(stripe, selection.code, { [plan]: price }, customer);
  return quote && quote.id === selection.id && quote.amounts[plan] === selection.amount
    ? quote.id : null;
}
