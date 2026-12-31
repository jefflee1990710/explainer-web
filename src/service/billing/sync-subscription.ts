import type Stripe from "stripe";
import { z } from "zod";
import { persistUxEvent } from "@/service/analytics/ux-tracker";
import { recordFirst } from '@/service/analytics/canvas-milestones';
import {
  getOrCreateStripePrices,
  getStripe,
} from "@/service/billing/stripe";
import { invoiceRefillCreditUsd, isPlanId, planByPriceId, PLANS } from "@/service/billing/plans";
import { grantPackCreditUsd, resetMonthlyCreditUsd, walletConcurrencyFilter } from "@/service/billing/credits";
import { applyMonthlyRefillUsd, resolveUserUsdBalance } from "@/service/billing/credit-balance";
import { checkoutPackCreditUsd } from "@/service/billing/promo";
import { CREDIT_PACKS, isPackId } from "@/service/billing/packs";
import { toUsdUnits } from "@/service/billing/usd";
import { recordPurchaseCommission } from "@/service/affiliate/engine";
import {
  scheduleOperatorActivityEmail,
  scheduleOperatorSubscriptionEmail,
} from "@/service/notify/operator-email";
import { paidPlanNotice } from "@/service/notify/operator-notice";
import {
  subscriptionsCollection,
  usersCollection,
} from "@/dao";
import type { SubscriptionStatus } from "@/model/subscription";

function periodDates(subscription: Stripe.Subscription) {
  const firstItem = subscription.items.data[0];
  const start = firstItem?.current_period_start || subscription.start_date;
  const end = firstItem?.current_period_end || subscription.start_date;
  return {
    currentPeriodStart: new Date(start * 1000),
    currentPeriodEnd: new Date(end * 1000),
  };
}

function resolvePlan(
  subscription: Stripe.Subscription,
  prices: Awaited<ReturnType<typeof getOrCreateStripePrices>>,
) {
  const priceId = subscription.items.data[0]?.price.id || "";
  const metaPlan = subscription.metadata.planId;
  return isPlanId(metaPlan) ? PLANS[metaPlan] : planByPriceId(priceId, prices);
}

export async function syncStripeSubscription(
  subscription: Stripe.Subscription,
  options?: { skipInitialRefill: boolean },
) {
  const clerkUserId =
    subscription.metadata.clerkUserId ||
    (typeof subscription.customer === "string" ? "" : "");
  const users = await usersCollection();
  const customerId =
    typeof subscription.customer === "string"
      ? subscription.customer
      : subscription.customer.id;

  let user = clerkUserId
    ? await users.findOne({ clerkUserId })
    : await users.findOne({ stripeCustomerId: customerId });

  if (!user && customerId) {
    user = await users.findOne({ stripeCustomerId: customerId });
  }
  if (!user) return;

  if (!user.stripeCustomerId) {
    await users.updateOne(
      { _id: user._id },
      { $set: { stripeCustomerId: customerId, updatedAt: new Date() } },
    );
  }

  const prices = await getOrCreateStripePrices();
  const priceId = subscription.items.data[0]?.price.id || "";
  const plan = resolvePlan(subscription, prices);
  const { currentPeriodStart, currentPeriodEnd } = periodDates(subscription);
  const status = subscription.status as SubscriptionStatus;

  const subscriptions = await subscriptionsCollection();
  const previous = await subscriptions.findOne({ stripeSubscriptionId: subscription.id });
  await subscriptions.updateOne(
    { stripeSubscriptionId: subscription.id },
    {
      $set: {
        userId: user._id,
        clerkUserId: user.clerkUserId,
        stripeCustomerId: customerId,
        stripeSubscriptionId: subscription.id,
        stripePriceId: priceId,
        planId: plan.id,
        status,
        monthlyCreditUsd: invoiceRefillCreditUsd(plan.id),
        currentPeriodStart,
        currentPeriodEnd,
        updatedAt: new Date(),
      },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true },
  );

  const notice = paidPlanNotice({
    status,
    planId: plan.id,
    notifiedPlanId: previous?.operatorNotifiedPlanId,
  });
  if (notice.action === "clear") {
    await subscriptions.updateOne(
      { stripeSubscriptionId: subscription.id },
      { $unset: { operatorNotifiedPlanId: "" } },
    );
  } else if (notice.action === "notify" && user.email) {
    // Claim this plan so a webhook retry or the paid invoice does not send twice.
    const claimed = await subscriptions.findOneAndUpdate(
      { stripeSubscriptionId: subscription.id, operatorNotifiedPlanId: { $ne: plan.id } },
      { $set: { operatorNotifiedPlanId: plan.id } },
    );
    if (claimed) {
      await scheduleOperatorSubscriptionEmail({
        name: user.name,
        email: user.email,
        planName: plan.name,
        planNameZh: plan.nameZh,
        amountUsd: plan.amountUsd,
        monthlyCreditUsd: invoiceRefillCreditUsd(plan.id),
        status,
        at: new Date(),
      });
    }
  }

  if (!options?.skipInitialRefill && (status === "active" || status === "trialing")) {
    const current = await users.findOne({ _id: user._id });
    if (current && toUsdUnits(resolveUserUsdBalance(current).creditUsd) === 0) {
      await resetMonthlyCreditUsd(user.clerkUserId, invoiceRefillCreditUsd(plan.id));
    }
  }
}

export async function grantCreditsFromInvoice(invoice: Stripe.Invoice) {
  const customerId =
    typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
  if (!customerId) return;
  const users = await usersCollection();
  const user = await users.findOne({ stripeCustomerId: customerId });
  if (!user) return;

  const parentSub = invoice.parent?.subscription_details?.subscription;
  const subscriptionId =
    typeof parentSub === "string" ? parentSub : parentSub?.id;
  if (!subscriptionId) return;

  const stripe = getStripe();
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  await syncStripeSubscription(subscription, { skipInitialRefill: true });

  const prices = await getOrCreateStripePrices();
  const plan = resolvePlan(subscription, prices);
  const creditUsd = invoiceRefillCreditUsd(plan.id);
  const eventKey = `invoice:${invoice.id || `${subscriptionId}:${invoice.created}`}`;
  // Claim the invoice in the same update as the refill. A retry can still finish commission work.
  for (let attempt = 0; ; attempt++) {
    const current = await users.findOne({ _id: user._id });
    if (!current) return;
    if (current.processedInvoiceIds?.includes(eventKey)) break;
    if (attempt >= 6) throw new Error("Concurrent invoice refill failed");
    const next = applyMonthlyRefillUsd({
      monthlyCreditUsd: creditUsd,
      bonusCreditUsd: resolveUserUsdBalance(current).bonusCreditUsd,
    });
    const now = new Date();
    const result = await users.updateOne({
      ...walletConcurrencyFilter(current), processedInvoiceIds: { $ne: eventKey },
    }, {
      $set: { ...next, creditMigratedAt: current.creditMigratedAt ?? now, updatedAt: now },
      $addToSet: { processedInvoiceIds: eventKey },
    });
    if (result.matchedCount) break;
  }

  // Commission + USD FIFO lot from the paid invoice amount.
  const amountPaidCents = invoice.amount_paid ?? 0;
  await recordPurchaseCommission({
    buyerClerkUserId: user.clerkUserId,
    amountPaidCents,
    creditUsd,
    lot: {
      source: "subscription",
      sourceId: invoice.id || `sub:${subscriptionId}:${invoice.created}`,
      creditUsd,
      amountPaidCents,
    },
    eventKey,
  });
}

async function recordCanvasCheckout(
  session: Stripe.Checkout.Session,
  event: "canvas_checkout_paid" | "canvas_checkout_expired",
) {
  const { packId, clerkUserId, canvasAttemptId } = session.metadata ?? {};
  const attemptId = z.uuid().safeParse(canvasAttemptId).data;
  if (!attemptId || !isPackId(packId) || !clerkUserId) return;

  // Attribution is optional and must never interrupt fulfillment.
  try {
    await persistUxEvent({ event, source: "server", clerkUserId, params: { attemptId, packId } });
  } catch {
    // Ignore analytics failures even if the tracker rejects.
  }
}

export async function recordExpiredPackCheckout(session: Stripe.Checkout.Session) {
  if (session.mode !== "payment" || session.status !== "expired" || session.payment_status !== "unpaid") return;
  await recordCanvasCheckout(session, "canvas_checkout_expired");
}

export async function grantPackFromCheckout(session: Stripe.Checkout.Session) {
  if (session.mode !== "payment") return;
  if (session.payment_status !== "paid") return;
  const packId = session.metadata?.packId;
  const clerkUserId = session.metadata?.clerkUserId;
  if (!isPackId(packId) || !clerkUserId) return;
  const pack = CREDIT_PACKS[packId];
  const grantedUsd = checkoutPackCreditUsd(pack.creditUsd, session.metadata?.creditUsd);
  const grantedAt = await grantPackCreditUsd(clerkUserId, grantedUsd, session.id);

  const amountPaidCents = session.amount_total ?? 0;
  if (grantedAt && amountPaidCents > 0) {
    await recordCanvasCheckout(session, "canvas_checkout_paid");
    await recordFirst('topup_after_insufficient_credit', clerkUserId, grantedAt);
  }
  await recordPurchaseCommission({
    buyerClerkUserId: clerkUserId,
    amountPaidCents,
    creditUsd: grantedUsd,
    lot: {
      source: "pack",
      sourceId: session.id,
      creditUsd: grantedUsd,
      amountPaidCents,
    },
    eventKey: `pack:${session.id}`,
  });

  const users = await usersCollection();
  const user = await users.findOne({ clerkUserId });
  if (!user?.email) return;

  // Reuse the persisted grant ledger to atomically claim one notice per paid checkout.
  const noticeKey = `operator-topup:${session.id}`;
  const claimed = await users.findOneAndUpdate(
    {
      _id: user._id,
      processedCheckoutIds: { $all: [session.id], $nin: [noticeKey] },
    },
    { $addToSet: { processedCheckoutIds: noticeKey } },
  );
  if (!claimed) return;

  await scheduleOperatorActivityEmail({
    kind: "topup",
    name: user.name,
    email: user.email,
    at: new Date(),
    amountUsd: amountPaidCents / 100,
    creditUsd: grantedUsd,
    referenceId: session.id,
  });
}
