"use client";

import { ArrowUpRight } from 'lucide-react';
import { useRef, useState, useTransition } from 'react';
import { requestPayoutAction } from '@/presentation/actions/affiliate';
import { useI18n } from '@/presentation/components/i18n-provider';
import { dashboardCopy, type Dashboard } from './dashboard-copy';

type Wallet = Pick<Dashboard, 'pendingUsd' | 'paidUsd' | 'thisMonthUsd' | 'canPayout' | 'payoutPending'>;

export function AffiliateWalletCard({ pendingUsd, paidUsd, thisMonthUsd, canPayout, payoutPending }: Wallet) {
  const { t, locale } = useI18n();
  const c = dashboardCopy(locale);
  const dialog = useRef<HTMLDialogElement>(null);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [pending, startTransition] = useTransition();
  const requested = payoutPending || submitted;
  const disabled = !canPayout || requested || pending;

  // Only the explicit confirmation calls the existing server-side eligibility check.
  function confirm() {
    if (disabled) return;
    dialog.current?.close();
    setError('');
    startTransition(async () => {
      try {
        const result = await requestPayoutAction();
        if (result.ok) setSubmitted(true);
        else setError(result.error);
      } catch {
        setError(c.error);
      }
    });
  }

  return (
    <section className="flex min-w-0 flex-col justify-between rounded-2xl border border-[var(--studio-line)] bg-[var(--studio-panel)] p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm text-muted">{c.balance}</h2>
          <p className="mt-1 text-3xl font-bold tracking-tight break-all sm:text-4xl">{pendingUsd} <span className="text-sm font-medium text-muted">USD</span></p>
        </div>
        {!requested && <button type="button" disabled={disabled} onClick={() => dialog.current?.showModal()} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-[var(--studio-ink)] px-4 text-sm font-semibold text-[var(--studio-panel)] disabled:cursor-not-allowed disabled:opacity-45">
          {pending ? t('common.loading') : t('affiliate.payoutRequest')}<ArrowUpRight aria-hidden size={16} />
        </button>}
      </div>
      <p role="status" className="mt-2 text-sm text-muted">{requested ? t('affiliate.payoutPending') : canPayout ? c.eligible : t('affiliate.payoutHint')}</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-500">{error}</p>}
      <dl className="mt-5 grid grid-cols-2 divide-x divide-[var(--studio-line)] border-t border-[var(--studio-line)] pt-4">
        {[[c.month, thisMonthUsd], [c.paid, paidUsd]].map(([label, amount]) => (
          <div key={label} className="first:pr-3 last:pl-4">
            <dt className="text-sm text-muted">{label}</dt><dd className="mt-1 text-xl font-semibold break-all">{amount}</dd>
          </div>
        ))}
      </dl>
      <dialog ref={dialog} aria-labelledby="payout-title" className="m-auto w-[min(92vw,24rem)] rounded-2xl bg-[var(--studio-panel)] p-6 text-[var(--studio-ink)] backdrop:bg-black/60">
        <h2 id="payout-title" className="text-lg font-bold">{t('affiliate.payoutRequest')} · {pendingUsd} USD</h2>
        <p className="my-4 text-sm text-muted">{t('affiliate.payoutHint')}</p>
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" className="min-h-11 cursor-pointer px-4" onClick={() => dialog.current?.close()}>{c.cancel}</button>
          <button type="button" className="min-h-11 cursor-pointer rounded-lg bg-[#c6f24b] px-4 font-semibold text-[#12151d]" disabled={disabled} onClick={confirm}>{c.confirm}</button>
        </div>
      </dialog>
    </section>
  );
}
