import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AdhocBonusProvider } from "@/presentation/components/adhoc-bonus";
import { I18nProvider } from "@/presentation/components/i18n-provider";
import { PLANS } from "@/service/billing/plans";
import { UsageView } from "./usage-view";
import { BillingPlanCard } from './billing-plan-card';

test('applied codes show the discounted charge without reducing monthly credits', () => {
  const card = (amounts: {starter?: number}) => renderToStaticMarkup(<I18nProvider initialLocale="en">
    <BillingPlanCard plan={PLANS.starter} subscribed={false} current={false} pending={false}
      quote={{code:'SAVE',id:'promo_test',duration:'once',months:null,amounts}} />
  </I18nProvider>);
  assert.match(card({starter: 4900}), /<s>\$59\.00<\/s>.*\$49\.00.*\$64\.90 USD Credit/);
  assert.match(card({starter: 0}), /\$0\.00/);
  assert.match(card({}), /Code not valid for this plan.*disabled/);
});

function renderUsage(subscribed: boolean) {
  return renderToStaticMarkup(
    <I18nProvider initialLocale="en">
      <AdhocBonusProvider percent={0}>
        <UsageView checkoutSuccess={false} creditUsd={0} creditLimitUsd={0} monthlyCreditUsd={0}
          bonusCreditUsd={0} subscribed={subscribed} activePlanId={subscribed ? "starter" : undefined}
          plans={Object.values(PLANS)} />
      </AdhocBonusProvider>
    </I18nProvider>,
  );
}

test("usage container fills the available width before evaluating container queries", () => {
  const root = renderUsage(false).match(/<div class="@container [^"]+"/)?.[0];
  assert.match(root ?? "", /\bw-full\b/);
});

test("new subscribers see list prices and a promotion code field", () => {
  const html = renderUsage(false);
  assert.match(html, /Promo code/);
  assert.match(html, /Apply/);
  assert.match(html, /\$59\.00/);
  assert.match(html, /\$64\.90 USD Credit/);
  assert.doesNotMatch(html, /\$52\.50 USD Credit|\$50\.15|extra USD Credit/);
  assert.match(html, /Subscribe Starter/);
  assert.match(html, /aria-valuenow="0"/);
});

test("active subscribers manage their subscription instead of opening a second checkout", () => {
  const html = renderUsage(true);
  assert.doesNotMatch(html, /Promo code/);
  assert.match(html, /Manage subscription/);
  assert.match(html, /\$59\.00/);
  assert.doesNotMatch(html, /Subscribe Starter|<s>/);
});
