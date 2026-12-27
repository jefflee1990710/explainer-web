import assert from "node:assert/strict";
import { test } from "node:test";
import {
  NEW_ACCOUNT_WINDOW_MS,
  operatorActivityHtml,
  operatorActivityText,
  operatorActivitySubject,
  accountEventKind,
  operatorAccountHtml,
  operatorAccountSubject,
  operatorUnsubscribeHtml,
  operatorUnsubscribeSubject,
  operatorSubscriptionHtml,
  operatorSubscriptionSubject,
  operatorSubscriptionText,
  paidPlanNotice,
} from "@/service/notify/operator-notice";

const now = Date.parse("2026-10-02T06:00:00.000Z");

test("canvas and topup notices include event details and escape user content", () => {
  const canvas = { kind: "canvas_created" as const, name: "<Ada>", email: "ada@example.com", at: new Date(now), canvasId: "canvas-1", canvasTitle: "<script>" };
  assert.match(operatorActivitySubject(canvas), /新建畫布/);
  assert.match(operatorActivityText(canvas), /canvas-1/);
  assert.match(operatorActivityHtml(canvas), /&lt;script&gt;/);
  assert.ok(!operatorActivityHtml(canvas).includes("<script>"));
  const topup = { ...canvas, kind: "topup" as const, amountUsd: 20, creditUsd: 24, referenceId: "cs_paid" };
  assert.match(operatorActivitySubject(topup), /成功儲值/);
  assert.match(operatorActivityText(topup), /cs_paid/);
  assert.match(operatorActivityText(topup), /24/);
});

test("video notices distinguish generation from top-ups and escape model names", () => {
  const copy = { kind: "video_generated" as const, name: "Ada", email: "ada@example.com", at: new Date(now), source: "<model>", referenceId: "job-1", canvasId: "canvas-1" };
  assert.equal(operatorActivitySubject(copy), "影片生成完成 · ada@example.com");
  assert.match(operatorActivityText(copy), /job-1/);
  assert.match(operatorActivityText(copy), /canvas-1/);
  assert.match(operatorActivityHtml(copy), /&lt;model&gt;/);
  assert.doesNotMatch(operatorActivityHtml(copy), /付款金額|<model>/);
});

test("a Firebase user created moments ago is a registration", () => {
  assert.equal(accountEventKind(now - 30_000, now), "registered");
  assert.equal(accountEventKind(now + 5_000, now), "registered");
  assert.equal(accountEventKind(now - NEW_ACCOUNT_WINDOW_MS - 1, now), "signed_in");
  assert.equal(accountEventKind(Number.NaN, now), "signed_in");
});

test("paid plan mail fires on first subscribe and upgrade, not renewal", () => {
  assert.deepEqual(paidPlanNotice({ status: "active", planId: "pro" }), { action: "notify" });
  assert.deepEqual(
    paidPlanNotice({ status: "active", planId: "pro", notifiedPlanId: "pro" }),
    { action: "skip" },
  );
  assert.deepEqual(
    paidPlanNotice({ status: "active", planId: "studio", notifiedPlanId: "pro" }),
    { action: "notify" },
  );
  assert.deepEqual(paidPlanNotice({ status: "past_due", planId: "pro", notifiedPlanId: "pro" }), {
    action: "skip",
  });
  assert.deepEqual(paidPlanNotice({ status: "canceled", planId: "pro", notifiedPlanId: "pro" }), {
    action: "clear",
  });
});

test("operator mail names the person and escapes html", () => {
  const at = new Date("2026-10-02T06:30:00.000Z");
  assert.equal(
    operatorAccountSubject({
      kind: "registered",
      name: "Ada",
      email: "ada@example.com",
      provider: "google.com",
      at,
    }),
    "新帳號 · ada@example.com",
  );
  const html = operatorAccountHtml({
    kind: "signed_in",
    name: "A<da>",
    email: "ada@example.com",
    provider: "password",
    at,
  });
  assert.match(html, /登入/);
  assert.match(html, /A&lt;da&gt;/);
  assert.doesNotMatch(html, /A<da>/);

  const subCopy = {
    name: "Ada",
    email: "ada@example.com",
    planName: "Pro",
    planNameZh: "專業",
    amountUsd: 129,
    monthlyCreditUsd: 129,
    status: "active",
    at,
  };
  const subText = operatorSubscriptionText(subCopy);
  assert.match(subText, /專業（Pro）/);
  assert.match(subText, /每月 USD Credit：\$129\.00/);
  assert.match(operatorSubscriptionHtml(subCopy), /每月 USD Credit/);
  assert.match(operatorSubscriptionHtml(subCopy), /\$129\.00/);
  assert.equal(
    operatorSubscriptionSubject(subCopy),
    "訂閱付費方案 · Pro · ada@example.com",
  );
});

test("unsubscribe notice names the inbox and escapes html", () => {
  const copy = { name: "A<da>", email: "ada@example.com", at: new Date("2026-10-02T06:30:00.000Z"), source: "email" as const };
  assert.equal(operatorUnsubscribeSubject(copy), "退訂 · ada@example.com");
  assert.match(operatorUnsubscribeHtml(copy), /A&lt;da&gt;/);
  assert.doesNotMatch(operatorUnsubscribeHtml(copy), /A<da>/);
});
