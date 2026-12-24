"use client";

import Image from "next/image";
import { useI18n } from "@/presentation/components/i18n-provider";
import type { PlanDefinition } from "@/service/billing/plans";
import type { PromotionQuote } from "@/service/billing/subscription-promotion";
import { formatUsd } from "@/service/billing/usd";
import { CheckoutButton } from "./billing-actions";

export function BillingPlanCard({ plan, quote, pending, subscribed, current }: {
  plan: PlanDefinition;
  quote: PromotionQuote | null;
  pending: boolean;
  subscribed: boolean;
  current: boolean;
}) {
  const { t, locale } = useI18n();
  const planName = t(`plans.${plan.id}.name`);
  const amount = quote?.amounts[plan.id];
  const promotion = quote && amount !== undefined ? { code: quote.code, id: quote.id, amount } : undefined;
  const price = promotion ? promotion.amount / 100 : plan.amountUsd;
  const featured = current || (!subscribed && plan.highlight);

  return (
    <article className={`flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-[var(--studio-panel)] ${featured ? "border-[var(--studio-teal)]" : "border-[var(--studio-line)]"}`}>
      <div className="relative aspect-[5/2] bg-[#12141c]">
        <Image src={`/pricing/${plan.id}-scro.png`} alt="" fill sizes="(max-width: 540px) 100vw, (max-width: 1200px) 50vw, 290px" className="object-cover" />
        {featured && <span className="absolute left-3 top-3 rounded-full bg-lime px-3 py-1 text-xs font-bold text-[#12141c]">{current ? t("billing.currentPlanLabel") : t("common.popular")}</span>}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <h3 className="font-display text-xl font-bold">{planName}</h3>
        <p className="flex-1 text-sm text-muted">{t(`plans.${plan.id}.blurb`)}</p>
        <div>
          {promotion && <p className="mb-1 text-sm text-muted"><s>{formatUsd(plan.amountUsd)}</s> · −{formatUsd(plan.amountUsd - price)}</p>}
          {quote && !promotion && <p className="mb-1 text-sm text-muted">{locale === 'zh-Hant' ? '此方案不適用' : locale === 'zh-Hans' ? '此方案不适用' : 'Code not valid for this plan'}</p>}
          <p><strong className="text-2xl tracking-tight">{formatUsd(price)}</strong> <span className="text-sm text-muted">{t("common.perMonth")}</span></p>
          <p className="mt-1 text-sm font-medium">{formatUsd(plan.monthlyCreditUsd)} USD Credit</p>
        </div>
        {/* Existing subscriptions are managed through Billing, not a second checkout. */}
        {!subscribed && <CheckoutButton planId={plan.id} promotion={promotion} disabled={pending || (!!quote && !promotion)} label={t("billing.subscribePlan", { plan: planName })} variant={featured ? "lime" : "accent"} />}
      </div>
    </article>
  );
}
