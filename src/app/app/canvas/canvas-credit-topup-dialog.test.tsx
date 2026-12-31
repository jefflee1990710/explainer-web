/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import React, { act } from "react";
// @ts-expect-error jsdom is installed without declarations.
import { JSDOM } from "jsdom";

// Stub all server and popup boundaries before loading the dialog.
const events: { name: string; attemptId: string; packId?: string }[] = [];
const answers: string[][] = [];
const checkouts: unknown[] = [];
let status = "success";
let claim = true;
let analyticsError = false;
let snapshots: number[] = [];
for (const [path, exports] of Object.entries({
  "@/presentation/actions/canvas-payment": {
    recordCanvasPaymentAction: async (name: string, data: { attemptId: string }) => {
      events.push({ name, ...data });
      if (analyticsError) throw new Error("offline");
      return claim;
    },
    answerCanvasSurveyAction: async (...args: string[]) => { answers.push(args); throw new Error("offline"); },
  },
  "@/presentation/actions/billing": {
    getCreditSnapshotAction: async () => ({ ok: true, creditUsd: snapshots.shift(), subscribed: false }),
    startPackCheckoutAction: async (...args: unknown[]) => {
      checkouts.push(args);
      if (status === "failed") throw new Error("unavailable");
      return { ok: true, url: "https://example.com" };
    },
  },
  "@/presentation/components/analytics/track": { track: () => {} },
  "@/presentation/components/app/billing/credits-changed": { notifyCreditsChanged: () => {} },
  "@/presentation/components/app/billing/checkout-popup": {
    openCheckoutPopup: () => status === "blocked" ? null : {},
    waitForCheckoutPopup: async () => status,
  },
})) {
  require.cache[require.resolve(path)] = { loaded: true, exports } as NodeModule;
}

async function mount(t: TestContext, isZh = false) {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, React, IS_REACT_ACT_ENVIRONMENT: true });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  events.length = answers.length = checkouts.length = 0;
  snapshots = [1, 6];
  const { CanvasCreditTopupDialog } = await import("./canvas-credit-topup-dialog");
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root")!);
  const result = { closed: 0, paid: 0 };
  t.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
    analyticsError = false;
    claim = true;
    status = "success";
  });
  await act(async () => root.render(<React.StrictMode>
    <CanvasCreditTopupDialog isZh={isZh} requiredUsd={3} availableUsd={1}
      onClose={() => result.closed++} onPaid={(amount) => { result.paid = amount; }} />
  </React.StrictMode>));
  return result;
}

const names = () => events.map(({ name }) => name);
const cancel = () => document.querySelector("dialog")?.dispatchEvent(new window.Event("cancel", { cancelable: true }));
const pay = () => act(async () => {
  const form = document.querySelector("form")!;
  for (let i = 0; i < 2; i++) form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
});

test("one dismissal claims one localized survey; one answer closes even offline", async (t) => {
  const result = await mount(t, true);
  await act(async () => { cancel(); cancel(); });
  assert.deepEqual(names(), ["canvas_topup_viewed", "canvas_topup_dismissed"]);
  assert.equal(result.closed, 0);
  assert.equal(document.querySelectorAll("button").length, 9);
  assert.match(document.body.textContent!, /略過/);
  const price = document.querySelector<HTMLButtonElement>('button[value="price"]')!;
  await act(async () => { price.click(); price.click(); });
  assert.deepEqual(answers, [[events[0].attemptId, "price"]]);
  assert.equal(result.closed, 1);
});

test("Escape skips the English survey", async (t) => {
  const result = await mount(t);
  await act(async () => document.querySelector<HTMLButtonElement>('button[type="button"]')!.click());
  assert.match(document.body.textContent!, /Skip/);
  await act(async () => { cancel(); });
  assert.deepEqual(answers, [[events[0].attemptId, "skip"]]);
  assert.equal(result.closed, 1);
});

test("tracking failure cannot block checkout or trigger a survey after payment", async (t) => {
  analyticsError = true;
  const result = await mount(t);
  await pay();
  await act(async () => { cancel(); });
  assert.equal(result.paid, 6);
  assert.deepEqual(names(), ["canvas_topup_viewed", "canvas_checkout_clicked", "canvas_checkout_opened", "canvas_credit_received"]);
  const id = events[0].attemptId;
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.ok(events.every((event) => event.attemptId === id));
  assert.deepEqual(checkouts, [["pack5", { popup: true, canvasAttemptId: id }]]);
});

test("pending grant suppresses duplicate payment and exit survey", async (t) => {
  const result = await mount(t);
  snapshots = Array(22).fill(1);
  t.mock.method(window, "setTimeout", (callback: () => void) => { callback(); return 1; });
  await pay();
  await pay();
  await act(async () => { cancel(); });
  assert.deepEqual(names(), ["canvas_topup_viewed", "canvas_checkout_clicked", "canvas_checkout_opened", "canvas_payment_pending"]);
  assert.deepEqual(result, { paid: 0, closed: 1 });
});

for (const [outcome, expected] of Object.entries({
  failed: ["canvas_checkout_failed"], blocked: ["canvas_popup_blocked"],
  closed: ["canvas_checkout_opened", "canvas_checkout_closed"],
  cancel: ["canvas_checkout_opened", "canvas_checkout_cancelled"],
})) {
  test(`${outcome}: checkout unlocks and unclaimed dismissal closes`, async (t) => {
    status = outcome;
    claim = false;
    const result = await mount(t);
    snapshots = [1, 1];
    await pay();
    analyticsError = outcome === "failed";
    await act(async () => { cancel(); });
    assert.deepEqual(names(), ["canvas_topup_viewed", "canvas_checkout_clicked", ...expected, "canvas_topup_dismissed"]);
    assert.deepEqual(result, { paid: 0, closed: 1 });
  });
}
