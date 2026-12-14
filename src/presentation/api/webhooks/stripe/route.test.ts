import assert from "node:assert/strict";
import test from "node:test";
import Stripe from "stripe";
import { POST } from "./route";

const body = JSON.stringify({ type: "scro.test", data: { object: {} } });
const secret = "whsec_test_only";

test("Stripe webhook requires configured secret and a valid signature", async () => {
  const previous = { key: process.env.STRIPE_SECRET_KEY, secret: process.env.STRIPE_WEBHOOK_SECRET };
  process.env.STRIPE_SECRET_KEY = "sk_test_placeholder";
  const request = (signature?: string) => new Request("https://www.scro.io/api/webhooks/stripe", {
    method: "POST", body,
    headers: signature ? { "stripe-signature": signature } : {},
  });
  try {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    assert.equal((await POST(request())).status, 503);
    process.env.STRIPE_WEBHOOK_SECRET = secret;
    assert.equal((await POST(request())).status, 400);
    assert.equal((await POST(request("t=0,v1=invalid"))).status, 400);
    const signature = Stripe.webhooks.generateTestHeaderString({ payload: body, secret });
    assert.equal((await POST(request(signature))).status, 200);
  } finally {
    if (previous.key === undefined) delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY = previous.key;
    if (previous.secret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = previous.secret;
  }
});
