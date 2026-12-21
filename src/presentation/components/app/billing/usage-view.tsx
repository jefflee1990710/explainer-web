"use client";

import Link from "next/link";
import { useEffect } from "react";
import { ArrowUpRight, CreditCard, ReceiptText, Wallet } from "lucide-react";
import type { PlanId } from "@/model/subscription";
import { track } from "@/presentation/components/analytics/track";
import { BillingPlanCard } from "./billing-plan-card";
import { BuyCreditsSection } from "./buy-credits-section";
import { useI18n } from "@/presentation/components/i18n-provider";
import { creditsUsedUsd } from "@/service/billing/credit-balance";
import type { PlanDefinition } from "@/service/billing/plans";
import { addUsd, formatUsd } from "@/service/billing/usd";

const linkStyle = "inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--studio-line)] px-4 text-sm font-semibold transition-colors hover:bg-[var(--studio-fill)]";

export function UsageView({
  checkoutSuccess,
  creditUsd,
  creditLimitUsd,
  monthlyCreditUsd,
  bonusCreditUsd,
  discountPercent,
  periodEnd,
  subscribed,
  activePlanId,
  subscriptionStatus,
  plans,
  purchase,
}: {
  checkoutSuccess: boolean;
  creditUsd: number;
  creditLimitUsd: number;
  monthlyCreditUsd: number;
  bonusCreditUsd: number;
  discountPercent: number;
  periodEnd?: Date;
  subscribed: boolean;
  activePlanId?: PlanId;
  subscriptionStatus?: string;
  plans: PlanDefinition[];
  purchase?: {
    sessionId: string;
    value: number;
    itemId: string;
    itemName: string;
  };
}) {
  const { locale, t } = useI18n();

  useEffect(() => {
    if (!purchase?.sessionId) return;
    const key = `ga-purchase-${purchase.sessionId}`;
    if (window.sessionStorage.getItem(key)) return;
    window.sessionStorage.setItem(key, "1");
    track("purchase", {
      transaction_id: purchase.sessionId,
      currency: "USD",
      value: purchase.value,
      items: [{ item_id: purchase.itemId, item_name: purchase.itemName, price: purchase.value, quantity: 1 }],
    });
  }, [purchase]);

  // Older wallets can predate the stored period limit.
  const { used, remaining, limit, ratio } = creditsUsedUsd(
    creditUsd, Math.max(creditLimitUsd, addUsd(monthlyCreditUsd, bonusCreditUsd)),
  );
  const planLabel = subscribed && activePlanId
    ? t("billing.currentPlanBadge", { plan: t(`plans.${activePlanId}.name`), status: subscriptionStatus || "" })
    : t("billing.payAsYouGoPlan");
  const title = locale === "zh-Hant" ? "用量與儲值" : locale === "zh-Hans" ? "用量与充值" : locale === "en" ? "Usage & credits" : t("billing.title");
  const usedLabel = locale === "zh-Hant" ? "已使用" : locale === "zh-Hans" ? "已使用" : "Used";

  return (
    <div className="@container mx-auto w-full min-w-0 max-w-6xl space-y-6 pb-12 tabular-nums">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold">{title}</h1>
        <nav className="flex flex-wrap gap-2">
          <Link href="/app/billing" className={linkStyle}><CreditCard size={16} aria-hidden />{t("billing.billingPortal")}</Link>
          <Link href="/app/invoices" className={linkStyle}><ReceiptText size={16} aria-hidden />{t("billing.invoicesPortal")}</Link>
        </nav>
      </header>
      {checkoutSuccess && <p role="status" className="rounded-xl bg-[var(--studio-cyan-soft)] px-4 py-3 text-sm">{t("billing.checkoutSuccess")}</p>}

      <div className="grid gap-4 @min-[820px]:grid-cols-[2fr_3fr]">
        <section className="flex min-w-0 flex-col justify-between gap-6 rounded-3xl bg-[#171a22] p-5 text-[#f4f4f6] sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-medium"><Wallet size={18} aria-hidden />{t("billing.currentBalanceLabel")}</h2>
            <span className="rounded-full bg-white/10 px-3 py-1 text-xs">{planLabel}</span>
          </div>
          <div>
            <p className="flex flex-wrap items-baseline gap-x-3"><strong className="break-all text-4xl tracking-tight sm:text-5xl">{formatUsd(remaining)}</strong><span className="text-sm text-slate-300">USD Credit</span></p>
            <div className="mt-5 flex justify-between gap-2 text-sm text-slate-300">
              <span>{usedLabel} {formatUsd(used)} / {formatUsd(limit)}</span>
              <span>{Math.round(ratio * 100)}%</span>
            </div>
            <div role="progressbar" aria-label={usedLabel} aria-valuenow={Math.round(ratio * 100)} aria-valuetext={`${formatUsd(used)} / ${formatUsd(limit)}`} className="mt-2 h-2 overflow-hidden rounded-full bg-white/15">
              <div className="h-full rounded-full bg-[var(--studio-teal)]" style={{ width: `${ratio * 100}%` }} />
            </div>
          </div>
          <div className="space-y-2 border-t border-white/15 pt-4 text-sm text-slate-300">
            <p>{subscribed || bonusCreditUsd > 0 ? t("billing.usageMonthlyDetail", { monthly: formatUsd(monthlyCreditUsd), bonus: formatUsd(bonusCreditUsd) }) : t("billing.payAsYouGoFooter")}</p>
            {periodEnd && <p>{t("billing.periodEndsStandalone", { date: periodEnd.toLocaleDateString(locale) })}</p>}
            <a href="#monthly-plans" className="inline-flex min-h-11 items-center gap-1 font-semibold text-[#c6f24b] hover:underline">{t("billing.seeCreditPlans")}<ArrowUpRight size={16} aria-hidden /></a>
          </div>
        </section>
        <BuyCreditsSection />
      </div>

      <section id="monthly-plans" className="scroll-mt-8 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-bold">{t("billing.monthlyPlansTitle")}</h2>
          {subscribed && <Link href="/app/billing" className={linkStyle}>{t("billing.manageSubscription")}<ArrowUpRight size={16} aria-hidden /></Link>}
        </div>
        <div className="mt-4 grid gap-4 @min-[470px]:grid-cols-2 @min-[960px]:grid-cols-4">
          {plans.map(plan => <BillingPlanCard key={plan.id} plan={plan} discountPercent={discountPercent} subscribed={subscribed} current={activePlanId === plan.id} />)}
        </div>
      </section>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--studio-line)] pt-5">
        <div><h2 className="font-bold">{t("landing.enterprise.cardLabel")}</h2><p className="mt-1 text-sm text-muted">{t("landing.enterprise.body")}</p></div>
        <Link href="/contact" className={linkStyle}>{t("landing.enterprise.cta")}<ArrowUpRight size={16} aria-hidden /></Link>
      </div>
    </div>
  );
}
