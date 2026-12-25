"use client";

import { useState } from 'react';
import { useI18n } from '@/presentation/components/i18n-provider';
import { AFFILIATE_TIERS } from '@/service/affiliate/rates';
import { dashboardCopy, type Dashboard } from './dashboard-copy';

export function AffiliateReferrals({ downline }: Pick<Dashboard, 'downline'>) {
  const { t, locale } = useI18n();
  const c = dashboardCopy(locale);
  const [tier, setTier] = useState(0);
  const rows = tier ? downline.filter(row => row.tier === tier) : downline;
  const colors = ['bg-[#e9e5ff]', 'bg-[#e2f3db]', 'bg-[#ffe7d3]', 'bg-[#dfeaff]'];
  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-[var(--studio-line)] bg-[var(--studio-panel)]">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-6">
        <h2 className="flex items-center gap-2 text-lg font-bold">{c.people}<span aria-live="polite" className="rounded-md bg-[var(--studio-fill)] px-2 py-1 text-xs">{rows.length}</span></h2>
        <div role="group" aria-label={c.tier} className="flex w-full rounded-xl bg-[var(--studio-fill)] p-1 sm:w-auto">
          {[0, ...AFFILIATE_TIERS].map(n => (
            <button type="button" key={n} aria-pressed={tier === n} onClick={() => setTier(n)} className="min-h-10 flex-1 cursor-pointer rounded-lg px-2 text-xs font-medium whitespace-nowrap text-muted aria-pressed:bg-[var(--studio-panel)] aria-pressed:text-[var(--studio-ink)] aria-pressed:shadow-sm sm:px-3">
              {n ? c.level(n) : c.all}
            </button>
          ))}
        </div>
      </div>
      {!rows.length ? <p className="px-5 py-10 text-center text-sm text-muted">{tier ? c.empty : t('affiliate.downlineEmpty')}</p> : (
        <table className="w-full table-fixed text-left text-sm">
          <thead className="bg-[var(--studio-fill)] text-xs text-muted">
            <tr>
              <th className="py-3 pl-4 font-medium sm:pl-6">{t('affiliate.colUser')}</th>
              <th className="w-12 font-medium">{c.tier}</th>
              <th className="hidden w-[22%] text-right font-medium sm:table-cell">{t('affiliate.colBought')}</th>
              <th className="w-[31%] pr-4 text-right font-medium sm:w-[24%] sm:pr-6">{t('affiliate.colEarned')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.id} className="border-t border-[var(--studio-line)]">
                <td className="py-3 pr-2 pl-4 sm:pl-6">
                  <div className="flex items-center gap-3">
                    <span aria-hidden className={`hidden size-9 shrink-0 place-items-center rounded-full font-semibold text-[#42485b] sm:grid ${colors[i % colors.length]}`}>{Array.from(row.name)[0]}</span>
                    <div className="min-w-0 break-words">
                      <p className="font-semibold">{row.name}</p><p className="text-xs text-muted">{row.email}</p>
                      <p className="text-xs text-muted sm:hidden">{t('affiliate.colBought')} {row.boughtUsd}</p>
                      {row.consumedCredits > 0 && <p className="text-xs text-muted">{t('affiliate.colConsumed')} {row.consumedCredits}</p>}
                    </div>
                  </div>
                </td>
                <td><span className="rounded-md bg-[var(--studio-fill)] px-2 py-1 text-xs">L{row.tier}</span></td>
                <td className="hidden text-right break-all sm:table-cell">{row.boughtUsd}</td>
                <td className="pr-4 text-right font-semibold break-all sm:pr-6"><span className="rounded-md bg-[var(--studio-cyan-soft)] px-1 py-0.5">{row.earnedUsd}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
