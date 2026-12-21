import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AdhocBonusProvider } from "@/presentation/components/adhoc-bonus";
import { I18nProvider } from "@/presentation/components/i18n-provider";
import { PLANS } from "@/service/billing/plans";
import { UsageView } from "./usage-view";

function renderUsage(subscribed: boolean, discountPercent: number) {
  return renderToStaticMarkup(
    <I18nProvider initialLocale="en">
      <AdhocBonusProvider percent={5}>
        <UsageView checkoutSuccess={false} creditUsd={0} creditLimitUsd={0} monthlyCreditUsd={0}
          bonusCreditUsd={0} subscribed={subscribed} activePlanId={subscribed ? "starter" : undefined}
          discountPercent={discountPercent} plans={Object.values(PLANS)} />
      </AdhocBonusProvider>
    </I18nProvider>,
  );
}

test("usage container fills the available width before evaluating container queries", () => {
  const root = renderUsage(false, 0).match(/<div class="@container [^"]+"/)?.[0];
  assert.match(root ?? "", /\bw-full\b/);
});

test("signup discounts apply to monthly prices only, preserving the refill and pack bonus", () => {
  const html = renderUsage(false, 15);
  assert.match(html, /\$50\.15/);
  assert.match(html, /\$64\.90 USD Credit/);
  assert.match(html, /\$52\.50 USD Credit/);
  assert.match(html, /Subscribe Starter/);
  assert.match(html, /aria-valuenow="0"/);
});

test("active subscribers manage their subscription instead of opening a second checkout", () => {
  const html = renderUsage(true, 0);
  assert.match(html, /Manage subscription/);
  assert.match(html, /\$59\.00/);
  assert.doesNotMatch(html, /Subscribe Starter|<s>/);
});
