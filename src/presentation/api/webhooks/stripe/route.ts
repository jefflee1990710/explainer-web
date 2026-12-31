import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { getStripe } from "@/service/billing/stripe";
import {
  grantCreditsFromInvoice,
  grantPackFromCheckout,
  recordExpiredPackCheckout,
  syncStripeSubscription,
} from "@/service/billing/sync-subscription";

export async function POST(request: Request) {
  const stripe = getStripe();
  const body = await request.text();
  const signature = request.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!secret) {
    return NextResponse.json({ error: "Stripe webhook is not configured" }, { status: 503 });
  }
  if (!signature) {
    return NextResponse.json({ error: "Missing Stripe signature" }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, secret);
  } catch {
    return NextResponse.json({ error: "Invalid Stripe payload" }, { status: 400 });
  }

  switch (event.type) {
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      await syncStripeSubscription(event.data.object as Stripe.Subscription);
      break;
    case "invoice.paid":
      await grantCreditsFromInvoice(event.data.object as Stripe.Invoice);
      break;
    case "checkout.session.expired":
      await recordExpiredPackCheckout(event.data.object);
      break;
    case "checkout.session.completed":
      await grantPackFromCheckout(event.data.object as Stripe.Checkout.Session);
      break;
    default:
      break;
  }

  return NextResponse.json({ received: true });
}
