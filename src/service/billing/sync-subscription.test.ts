import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { z } from "zod";
import type Stripe from "stripe";
import { CREDIT_PACKS, isPackId } from "./packs";
import { checkoutPackCreditUsd } from "./promo";

const canvasAttemptId = "c5ab4ed2-37bb-4cda-a234-19b5d5ff0bb1";

// Execute the real checkout path with all persistence, payment and mail dependencies mocked.
const compiled = ts.transpileModule(
  readFileSync(new URL("./sync-subscription.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;

type Notice = {
  kind: string;
  name: string;
  email: string;
  at: Date;
  amountUsd: number;
  creditUsd: number;
  referenceId: string;
};

function fixture(options: {
  email?: string;
  missingUser?: boolean;
  skipGrant?: boolean;
  failGrant?: boolean;
  failCommission?: boolean;
} = {}) {
  const milestones: unknown[][] = [];
  const processedCheckoutIds = new Set<string>();
  const notices: Notice[] = [];
  const events: string[] = [];
  const claims: unknown[] = [];
  const user = { _id: "user-id", clerkUserId: "firebase-uid", name: "Buyer", email: options.email ?? "buyer@example.com" };
  const users = {
    findOne: async () => options.missingUser ? null : user,
    findOneAndUpdate: async (
      filter: { _id: string; processedCheckoutIds: { $all: string[]; $nin: string[] } },
      update: { $addToSet: { processedCheckoutIds: string } },
    ) => {
      claims.push(filter);
      assert.equal(filter._id, user._id);
      if (!filter.processedCheckoutIds.$all.every(id => processedCheckoutIds.has(id))) return null;
      if (filter.processedCheckoutIds.$nin.some(id => processedCheckoutIds.has(id))) return null;
      processedCheckoutIds.add(update.$addToSet.processedCheckoutIds);
      events.push("claim");
      return user;
    },
  };
  const conversions: unknown[] = [];
  const dependencies: Record<string, unknown> = {
    zod: { z },
    "@/service/analytics/ux-tracker": { persistUxEvent: async (input: unknown) => {
      conversions.push(structuredClone(input));
    } },
    "@/service/analytics/canvas-milestones": { recordFirst: async (...args: unknown[]) => milestones.push(args) },
    "@/service/billing/stripe": {},
    "@/service/billing/plans": {},
    "@/service/billing/credit-balance": {},
    "@/service/billing/usd": {},
    "@/service/notify/operator-notice": {},
    "@/service/billing/packs": { CREDIT_PACKS, isPackId },
    "@/service/billing/promo": { checkoutPackCreditUsd },
    "@/service/billing/credits": {
      grantPackCreditUsd: async (uid: string, creditUsd: number, checkoutId: string) => {
        events.push("grant");
        assert.equal(uid, user.clerkUserId);
        assert.equal(creditUsd, 10.5);
        if (options.failGrant) throw new Error("grant failed");
        if (options.skipGrant || options.missingUser || processedCheckoutIds.has(checkoutId)) return null;
        processedCheckoutIds.add(checkoutId);
        return new Date();
      },
    },
    "@/service/affiliate/engine": {
      recordPurchaseCommission: async (input: { eventKey: string; creditUsd: number }) => {
        events.push("commission");
        assert.equal(input.eventKey, "pack:cs_paid");
        assert.equal(input.creditUsd, 10.5);
        if (options.failCommission) throw new Error("commission failed");
      },
    },
    "@/service/notify/operator-email": {
      scheduleOperatorActivityEmail: (notice: Notice) => {
        events.push("notify");
        notices.push(notice);
      },
    },
    "@/dao": { usersCollection: async () => users },
  };
  const exports = {} as typeof import("./sync-subscription");
  runInNewContext(compiled, {
    exports,
    Date,
    require: (id: string) => {
      assert.ok(Object.hasOwn(dependencies, id), `Unexpected dependency: ${id}`);
      return dependencies[id];
    },
  });
  assert.ok(exports.grantPackFromCheckout);
  const grant = exports.grantPackFromCheckout;
  const session = (overrides: Record<string, unknown> = {}) => ({
    id: "cs_paid", mode: "payment", payment_status: "paid", amount_total: 875,
    metadata: { packId: "pack10", clerkUserId: user.clerkUserId, creditUsd: "10.5" }, ...overrides,
  }) as unknown as Stripe.Checkout.Session;
  return { grant, session, notices, events, claims, processedCheckoutIds, options, milestones,
    conversions, expire: exports.recordExpiredPackCheckout };
}

test("Canvas conversion requires a fresh paid grant and valid attribution", async () => {
  const f = fixture();
  const metadata = { ...f.session().metadata, canvasAttemptId };
  await Promise.all([f.grant(f.session({ metadata })), f.grant(f.session({ metadata }))]);
  assert.deepEqual(f.conversions, [{ event: "canvas_checkout_paid", source: "server",
    clerkUserId: "firebase-uid", params: { attemptId: canvasAttemptId, packId: "pack10" } }]);
  for (const overrides of [{}, { metadata, amount_total: 0 }, { metadata, payment_status: "unpaid" },
    { metadata: { ...metadata, canvasAttemptId: "invalid" } }]) {
    const other = fixture();
    await other.grant(other.session(overrides));
    assert.deepEqual(other.conversions, []);
  }
});

test("Canvas expiry ignores unrelated sessions and never grants credits", async () => {
  const f = fixture();
  const metadata = { ...f.session().metadata, canvasAttemptId };
  const expired = f.session({ metadata, status: "expired", payment_status: "unpaid" });
  await f.expire(expired);
  await f.expire({ ...expired, mode: "subscription" });
  await f.expire({ ...expired, metadata: null });
  assert.deepEqual(f.conversions, [{ event: "canvas_checkout_expired", source: "server",
    clerkUserId: "firebase-uid", params: { attemptId: canvasAttemptId, packId: "pack10" } }]);
  assert.deepEqual(f.events, []);
});

test("pack checkout only forwards UUID attempts to Stripe session metadata", async () => {
  const actions = {} as typeof import("./actions");
  const sessions: Stripe.Checkout.SessionCreateParams[] = [];
  const dependencies: Record<string, unknown> = {
    zod: { z },
    "@/service/auth": { requireAppUser: async () => ({ clerkUserId: "buyer", stripeCustomerId: "cus" }) },
    "@/service/billing/checkout-urls": { checkoutUrls: () => ({}) },
    "@/service/billing/packs": { CREDIT_PACKS, isPackId },
    "@/service/billing/stripe": {
      getOrCreateStripePrices: async () => ({ creditPacks: { pack10: { priceId: "price" } } }),
      getStripe: () => ({ checkout: { sessions: { create: async (params: Stripe.Checkout.SessionCreateParams) => {
        sessions.push(params);
        return { url: "https://example.com" };
      } } } }),
    },
  };
  const code = ts.transpileModule(readFileSync(new URL("./actions.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  runInNewContext(code, { exports: actions, require: (id: string) => dependencies[id] ?? {} });
  for (const id of [canvasAttemptId, "invalid", undefined]) {
    assert.ok((await actions.startPackCheckoutAction("pack10", { popup: true, canvasAttemptId: id })).ok);
  }
  assert.deepEqual(sessions.map(s => s.metadata?.canvasAttemptId), [canvasAttemptId, undefined, undefined]);
});

test('only a fresh positive paid grant checks prior insufficient credit, without checkout data', async () => {
  for (const [skipGrant, amount_total, count] of [[false, 875, 1], [false, 0, 0], [true, 875, 0]] as const) {
    const f = fixture({ skipGrant, email: '' });
    await f.grant(f.session({ amount_total }));
    await f.grant(f.session({ amount_total }));
    assert.equal(f.milestones.length, count);
    if (count) {
      assert.deepEqual(f.milestones[0].slice(0, 2), ['topup_after_insufficient_credit', 'firebase-uid']);
      assert.ok(f.milestones[0][2] instanceof Date);
      assert.equal(f.milestones[0].length, 3);
    }
  }
});

test("paid topup schedules buyer identity, actual payment and bonus credits after grant and commission", async () => {
  const f = fixture();
  const before = Date.now();
  await f.grant(f.session());
  assert.deepEqual(f.events, ["grant", "commission", "claim", "notify"]);
  assert.equal(f.notices.length, 1);
  const notice = f.notices[0]!;
  assert.equal(notice.kind, "topup");
  assert.equal(notice.name, "Buyer");
  assert.equal(notice.email, "buyer@example.com");
  assert.equal(notice.amountUsd, 8.75);
  assert.equal(notice.creditUsd, 10.5);
  assert.equal(notice.referenceId, "cs_paid");
  assert.ok(notice.at instanceof Date);
  assert.ok(notice.at.getTime() >= before && notice.at.getTime() <= Date.now());
});

test("sequential and concurrent webhook replays persist only one notification claim", async () => {
  const f = fixture();
  await Promise.all([f.grant(f.session()), f.grant(f.session()), f.grant(f.session())]);
  await f.grant(f.session());
  assert.equal(f.notices.length, 1);
  assert.ok(f.processedCheckoutIds.has("operator-topup:cs_paid"));
  assert.ok(f.processedCheckoutIds.has("cs_paid"));
});

test("unpaid, no-payment-required, subscription and invalid metadata sessions never grant or notify", async () => {
  const f = fixture();
  for (const overrides of [
    { payment_status: "unpaid" },
    { payment_status: "no_payment_required" },
    { mode: "subscription" },
    { metadata: { packId: "invalid", clerkUserId: "firebase-uid" } },
    { metadata: { packId: "pack10" } },
    { metadata: null },
  ]) await f.grant(f.session(overrides));
  assert.deepEqual(f.events, []);
  assert.equal(f.claims.length, 0);
});

test("failed grant or commission never claims notification; commission retry can notify", async () => {
  const failedGrant = fixture({ failGrant: true });
  await assert.rejects(failedGrant.grant(failedGrant.session()), /grant failed/);
  assert.deepEqual(failedGrant.events, ["grant"]);
  assert.equal(failedGrant.claims.length, 0);

  const f = fixture({ failCommission: true });
  await assert.rejects(f.grant(f.session()), /commission failed/);
  assert.equal(f.claims.length, 0);
  assert.equal(f.notices.length, 0);
  f.options.failCommission = false;
  await f.grant(f.session());
  assert.equal(f.notices.length, 1);
});

test("a grant that did not persist the checkout cannot claim a notification", async () => {
  const f = fixture({ skipGrant: true });
  await f.grant(f.session());
  assert.equal(f.claims.length, 1);
  assert.equal(f.notices.length, 0);
});

test("missing buyer email or user preserves grant and commission without claiming notification", async () => {
  for (const options of [{ email: "" }, { missingUser: true }]) {
    const f = fixture(options);
    await f.grant(f.session());
    assert.deepEqual(f.events, ["grant", "commission"]);
    assert.equal(f.claims.length, 0);
    assert.equal(f.notices.length, 0);
  }
});

test("missing payment total cannot generate a list-price commission", async () => {
  const f = fixture();
  await f.grant(f.session({ amount_total: null }));
  assert.equal(f.notices[0]?.amountUsd, 0);
});

test("invoice retries preserve spent balances and forward only actual cash, including zero", async () => {
  const user = { _id: "user", clerkUserId: "buyer", stripeCustomerId: "cus", creditUsd: 0, processedInvoiceIds: [] as string[] };
  const payments: number[] = [];
  const subscription = {
    id: "sub", metadata: { planId: "starter" }, customer: "cus", status: "active",
    items: { data: [{ price: { id: "price" } }] }, start_date: 123,
  };
  const dependencies = {
    "@/service/billing/stripe": {
      getStripe: () => ({ subscriptions: { retrieve: async () => subscription } }),
      getOrCreateStripePrices: async () => ({}),
    },
    "@/service/billing/plans": {
      isPlanId: () => true, PLANS: { starter: { id: "starter", amountUsd: 59 } }, invoiceRefillCreditUsd: () => 59,
    },
    "@/service/notify/operator-notice": { paidPlanNotice: () => ({ action: "skip" }) },
    "@/service/billing/credits": { walletConcurrencyFilter: () => ({ clerkUserId: user.clerkUserId }) },
    "@/service/billing/credit-balance": {
      resolveUserUsdBalance: () => ({ bonusCreditUsd: 0 }),
      applyMonthlyRefillUsd: ({ monthlyCreditUsd }: { monthlyCreditUsd: number }) => ({ creditUsd: monthlyCreditUsd }),
    },
    "@/dao": {
      subscriptionsCollection: async () => ({ findOne: async () => null, updateOne: async () => ({}) }),
      usersCollection: async () => ({
        findOne: async () => user,
        updateOne: async (_filter: unknown, update: { $addToSet: { processedInvoiceIds: string }; $set: { creditUsd: number } }) => {
          user.processedInvoiceIds.push(update.$addToSet.processedInvoiceIds);
          user.creditUsd = update.$set.creditUsd;
          return { matchedCount: 1 };
        },
      }),
    },
    "@/service/affiliate/engine": {
      recordPurchaseCommission: async (input: { amountPaidCents: number; lot: { amountPaidCents: number } }) => {
        assert.equal(input.amountPaidCents, input.lot.amountPaidCents);
        payments.push(input.amountPaidCents);
      },
    },
  };
  const exports = {} as typeof import("./sync-subscription");
  runInNewContext(compiled, { exports, require: (id: keyof typeof dependencies) => dependencies[id] ?? {} });
  for (const amount_paid of [0, 1250]) {
    const invoice = { id: `in_${amount_paid}`, customer: "cus", amount_paid, parent: { subscription_details: { subscription: "sub" } } } as Stripe.Invoice;
    await exports.grantCreditsFromInvoice(invoice);
    assert.equal(user.creditUsd, 59);
    user.creditUsd = 0;
    await exports.grantCreditsFromInvoice(invoice);
    assert.equal(user.creditUsd, 0);
  }
  assert.deepEqual(user.processedInvoiceIds, ["invoice:in_0", "invoice:in_1250"]);
  assert.deepEqual(payments, [0, 0, 1250, 1250]);
});
