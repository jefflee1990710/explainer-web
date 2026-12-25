"use client";

import { ChevronDown } from 'lucide-react';
import { useI18n } from '@/presentation/components/i18n-provider';
import { AFFILIATE_TIERS, BUY_RATES, maxStackPct } from '@/service/affiliate/rates';
import { AffiliateInvite } from './affiliate-invite';
import { AffiliateReferrals } from './affiliate-referrals';
import { AffiliateWalletCard } from './affiliate-wallet-card';
import { dashboardCopy, type Dashboard } from './dashboard-copy';

export function AffiliateView({ code, link, downline, ...wallet }: Dashboard) {
  const { t, locale } = useI18n();
  const c = dashboardCopy(locale);
  // Scale bars against the largest individual rate, not the combined commission.
  const peak = Math.max(...Object.values(BUY_RATES));
  return (
    <div className="mx-auto w-full max-w-[68rem] space-y-4 py-4 text-[var(--studio-ink)] tabular-nums sm:space-y-5">
      <header className="mb-6">
        <p className="mb-1 text-xs font-semibold tracking-[0.16em] text-muted">SCRO / AFFILIATE</p>
        <h1 className="text-3xl font-bold tracking-tight">{c.title}</h1>
      </header>
      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr] lg:gap-5">
        <AffiliateInvite code={code} link={link} />
        <AffiliateWalletCard {...wallet} />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-5">
        <AffiliateReferrals downline={downline} />
        <section className="rounded-2xl border border-[var(--studio-line)] bg-[var(--studio-panel)] p-5 sm:p-6">
          <h2 className="text-lg font-bold">{t('affiliate.ratesTitle')}</h2>
          <p className="mt-2 text-sm leading-6 text-muted">{c.rates}</p>
          {AFFILIATE_TIERS.map(tier => (
            <div key={tier} className="mt-5">
              <div className="flex justify-between gap-2 text-sm">
                <span>{c.level(tier)}{tier === 1 && ` · ${c.direct}`}</span>
                <strong>{BUY_RATES[tier] * 100}%</strong>
              </div>
              <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--studio-fill)]">
                <div className={`h-full rounded-full ${tier === 1 ? 'bg-[#99ca2c]' : 'bg-[var(--studio-muted)]'}`} style={{ width: `${peak ? BUY_RATES[tier] / peak * 100 : 0}%` }} />
              </div>
            </div>
          ))}
          <p className="mt-6 border-t border-[var(--studio-line)] pt-4 text-xs leading-5 text-muted">{t('affiliate.rateTotal', { pct: String(maxStackPct()) })}</p>
        </section>
      </div>
      <details className="group rounded-2xl border border-[var(--studio-line)] bg-[var(--studio-panel)] px-5 text-sm">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between font-semibold">{c.faq}<ChevronDown aria-hidden className="size-4 group-open:rotate-180" /></summary>
        <p className="pb-5 text-muted">{t('affiliate.payoutHint')}</p>
      </details>
    </div>
  );
}
