import type Stripe from "stripe";
import { z } from "zod";
import { requireAppUser } from "@/service/auth";
import { checkoutUrls } from "@/service/billing/checkout-urls";
import { resolveUserUsdBalance } from "@/service/billing/credit-balance";
import { checkoutPromotion, quotePromotion, type PromotionSelection } from './subscription-promotion';
import { CREDIT_PACKS, isPackId } from "@/service/billing/packs";
import { isPlanId, PLAN_IDS, PLAN_RANK, PLANS, priceIdForPlan } from "@/service/billing/plans";
import {
  getActiveSubscription,
  isSubscriptionActive,
  resetMonthlyCreditUsd,
} from "@/service/billing/credits";
import { getOrCreateStripePrices, getStripe } from "@/service/billing/stripe";
import { syncStripeSubscription } from "@/service/billing/sync-subscription";
import { getAppUrl } from "@/util/app-url";
import { usersCollection } from "@/dao";
import type { PackId } from "@/model/billing-settings";
import type { PlanId } from "@/model/subscription";

export type CheckoutOptions = {
  // Open Stripe in a popup; success returns to /checkout/done.
  popup?: boolean;
};

export async function previewPromotionAction(code: string) {
  const user = await requireAppUser();
  if (typeof code !== 'string' || !code.trim() || code.length > 128) return null;
  const prices = await getOrCreateStripePrices();
  const ids = Object.fromEntries(PLAN_IDS.map(id => [id, priceIdForPlan(id, prices)]));
  return quotePromotion(getStripe(), code, ids, user.stripeCustomerId);
}

export async function startCheckoutAction(planId: PlanId, options: CheckoutOptions & { promotion?: PromotionSelection } = {}) {
  const user = await requireAppUser();
  if (!isPlanId(planId)) {
    return { ok: false as const, error: "找不到方案" };
  }

  const stripe = getStripe();
  const prices = await getOrCreateStripePrices();
  const priceId = priceIdForPlan(planId, prices);
  if (!priceId) {
    return { ok: false as const, error: "方案尚未開放訂閱" };
  }

  let customerId = user.stripeCustomerId;
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: user.email,
      name: user.name,
      metadata: { clerkUserId: user.clerkUserId },
    });
    customerId = customer.id;
    const users = await usersCollection();
    await users.updateOne(
      { _id: user._id },
      { $set: { stripeCustomerId: customerId, updatedAt: new Date() } },
    );
  }

  const urls = checkoutUrls({ planId }, options.popup);
  const promotion = options.promotion !== undefined
    ? await checkoutPromotion(stripe, options.promotion, planId, priceId, customerId)
    : null;
  if (options.promotion !== undefined && !promotion) {
    return { ok: false as const, error: 'PROMOTION_CHANGED' };
  }
  const monthlyCreditUsd = String(PLANS[planId].monthlyCreditUsd);
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: urls.success_url,
    cancel_url: urls.cancel_url,
    ...(promotion ? { discounts: [{ promotion_code: promotion }] } : {}),
    metadata: { clerkUserId: user.clerkUserId, planId, monthlyCreditUsd },
    subscription_data: {
      metadata: { clerkUserId: user.clerkUserId, planId, monthlyCreditUsd },
    },
  });

  if (!session.url) {
    return { ok: false as const, error: "無法建立付款頁" };
  }
  return { ok: true as const, url: session.url };
}

function invoiceObject(invoice: Stripe.Subscription["latest_invoice"]) {
  return invoice && typeof invoice !== "string" ? invoice : null;
}

// Move an existing subscription to a higher plan and invoice the difference.
export async function startPlanUpgradeAction(planId: PlanId, options: CheckoutOptions = {}) {
  const user = await requireAppUser();
  if (!isPlanId(planId)) {
    return { ok: false as const, error: "找不到方案" };
  }

  const sub = await getActiveSubscription(user.clerkUserId);
  if (!sub || !isSubscriptionActive(sub)) {
    return startCheckoutAction(planId, options);
  }
  if (PLAN_RANK[planId] <= PLAN_RANK[sub.planId]) {
    return { ok: false as const, error: "請選擇更高的方案" };
  }

  const stripe = getStripe();
  const prices = await getOrCreateStripePrices();
  const priceId = priceIdForPlan(planId, prices);
  if (!priceId) {
    return { ok: false as const, error: "方案尚未開放訂閱" };
  }

  const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId);
  const itemId = stripeSub.items.data[0]?.id;
  if (!itemId) {
    return { ok: false as const, error: "找不到訂閱項目" };
  }

  try {
    const monthlyCreditUsd = PLANS[planId].monthlyCreditUsd;
    const updated = await stripe.subscriptions.update(sub.stripeSubscriptionId, {
      items: [{ id: itemId, price: priceId }],
      metadata: {
        clerkUserId: user.clerkUserId,
        planId,
        monthlyCreditUsd: String(monthlyCreditUsd),
      },
      // Leave any existing Stripe subscription discount untouched on upgrade.
      proration_behavior: "always_invoice",
      payment_behavior: "pending_if_incomplete",
      expand: ["latest_invoice"],
    });
    await syncStripeSubscription(updated);

    const invoice = invoiceObject(updated.latest_invoice);
    if (invoice?.status === "paid") {
      await resetMonthlyCreditUsd(user.clerkUserId, monthlyCreditUsd);
      return { ok: true as const, url: null };
    }
    if (invoice?.hosted_invoice_url) {
      return { ok: true as const, url: invoice.hosted_invoice_url };
    }
    return { ok: false as const, error: "升級尚未完成，請再試一次" };
  } catch {
    return { ok: false as const, error: "升級失敗，請再試一次" };
  }
}

export async function startPortalAction() {
  const user = await requireAppUser();
  if (!user.stripeCustomerId) {
    return { ok: false as const, error: "尚未有付款資料" };
  }
  const stripe = getStripe();
  const session = await stripe.billingPortal.sessions.create({
    customer: user.stripeCustomerId,
    return_url: `${getAppUrl()}/app/billing`,
  });
  return { ok: true as const, url: session.url };
}

export async function startPackCheckoutAction(
  packId: PackId,
  options: CheckoutOptions & { canvasAttemptId?: string } = {},
) {
  const user = await requireAppUser();
  if (!isPackId(packId)) {
    return { ok: false as const, error: "找不到儲值包" };
  }

  const pack = CREDIT_PACKS[packId];
  const stripe = getStripe();
  const prices = await getOrCreateStripePrices();
  const priceId = prices.creditPacks[packId]?.priceId;
  if (!priceId) {
    return { ok: false as const, error: "儲值尚未開放" };
  }

  let customerId = user.stripeCustomerId;
  if (!customerId) {
    const customer = await stripe.customers.create({
      email: user.email,
      name: user.name,
      metadata: { clerkUserId: user.clerkUserId },
    });
    customerId = customer.id;
    const users = await usersCollection();
    await users.updateOne(
      { _id: user._id },
      { $set: { stripeCustomerId: customerId, updatedAt: new Date() } },
    );
  }

  const urls = checkoutUrls({ packId }, options.popup);
  // Invalid analytics input must not block checkout.
  const canvasAttemptId = z.uuid().safeParse(options.canvasAttemptId).data;
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    invoice_creation: { enabled: true },
    customer: customerId,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: urls.success_url,
    cancel_url: urls.cancel_url,
    metadata: {
      clerkUserId: user.clerkUserId,
      packId,
      creditUsd: String(pack.creditUsd),
      ...(canvasAttemptId ? { canvasAttemptId } : {}),
    },
  });

  if (!session.url) {
    return { ok: false as const, error: "無法建立付款頁" };
  }
  return { ok: true as const, url: session.url };
}

export type CreditSnapshotResult =
  | {
      ok: true;
      creditUsd: number;
      creditLimitUsd: number;
      subscribed: boolean;
      planId: PlanId | null;
    }
  | { ok: false; error: string };

// Header meter poll: just the USD credit wallet, no page revalidate.
export async function getCreditSnapshotAction(): Promise<CreditSnapshotResult> {
  try {
    const user = await requireAppUser();
    const sub = await getActiveSubscription(user.clerkUserId);
    const subscribed = isSubscriptionActive(sub);
    const balance = resolveUserUsdBalance(user);
    return {
      ok: true,
      creditUsd: balance.creditUsd,
      creditLimitUsd: balance.creditLimitUsd,
      subscribed,
      planId: subscribed && sub ? sub.planId : null,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "讀取 USD Credit 失敗",
    };
  }
}
