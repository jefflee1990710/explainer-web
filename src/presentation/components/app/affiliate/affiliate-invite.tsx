"use client";

import { Check, Copy, Link2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/presentation/components/i18n-provider';
import { dashboardCopy, type Dashboard } from './dashboard-copy';

export function AffiliateInvite({ link, code }: Pick<Dashboard, 'link' | 'code'>) {
  const { locale, t } = useI18n();
  const c = dashboardCopy(locale);
  const [status, setStatus] = useState<'link' | 'code' | 'error' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(kind: 'link' | 'code') {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(kind === 'link' ? link : code);
      setStatus(kind);
      timer.current = setTimeout(() => setStatus(null), 1800);
    } catch {
      setStatus('error');
    }
  }

  return (
    <section className="relative isolate min-w-0 overflow-hidden rounded-2xl border border-[var(--studio-line)] bg-[#12151d] p-5 text-[#fff] sm:p-7">
      <svg aria-hidden viewBox="0 0 270 220" className="absolute -top-20 -right-16 -z-10 w-64 -rotate-32 fill-none stroke-[#c6f24b]/30">
        {Array.from({ length: 24 }, (_, i) => <ellipse key={i} cx={130 + i * 3} cy={50 + i * 5} rx="100" ry="52" />)}
      </svg>
      <h2 className="text-xl font-bold">{c.invite}</h2>
      <p className="mt-2 max-w-sm text-sm leading-6 text-[#c1c7d3]">{c.intro}</p>
      <div className="mt-6 flex flex-wrap items-center gap-2 rounded-xl border border-[#434855] bg-[#292d37] p-2 sm:pl-4">
        <Link2 aria-hidden size={17} />
        <input readOnly aria-label={c.invite} value={link} onFocus={event => event.target.select()} className="min-w-0 flex-1 truncate bg-transparent text-sm" />
        <button type="button" onClick={() => copy('link')} className="min-h-11 w-full cursor-pointer rounded-lg bg-[#c6f24b] px-4 text-sm font-semibold text-[#141720] hover:brightness-95 sm:w-auto">
          {status === 'link' ? t('affiliate.copied') : t('affiliate.copyLink')}
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        <span className="text-[#c1c7d3]">{c.code}</span>
        <span className="font-mono font-bold tracking-widest break-all select-all">{code}</span>
        <button type="button" aria-label={t('affiliate.copyCode')} title={t('affiliate.copyCode')} onClick={() => copy('code')} className="grid size-11 cursor-pointer place-items-center rounded-lg hover:bg-white/10">
          {status === 'code' ? <Check size={18} /> : <Copy size={18} />}
        </button>
        <span role="status" className="text-xs">{status === 'error' ? c.copyError : status === 'code' ? t('affiliate.copied') : ''}</span>
      </div>
    </section>
  );
}
