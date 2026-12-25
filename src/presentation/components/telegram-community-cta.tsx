'use client';

import { ArrowUpRight, Send } from 'lucide-react';
import { useI18n } from './i18n-provider';
import { TELEGRAM_COMMUNITY_URL, telegramCopy } from './telegram-community-copy';

export function TelegramCommunityCta() {
  const { locale } = useI18n();
  const copy = telegramCopy(locale);
  return <section aria-label={copy.title} className="my-10 rounded-2xl border border-[#c6f24b]/25 bg-[#c6f24b]/5 p-6 sm:p-8"><Send aria-hidden className="mb-4 size-6 text-[#c6f24b]" /><h2 className="text-xl font-bold tracking-tight text-white">{copy.title}</h2><p className="mt-3 max-w-xl text-sm leading-6 text-zinc-300">{copy.body}</p><a href={TELEGRAM_COMMUNITY_URL} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex min-h-11 items-center gap-3 rounded-full bg-[#c6f24b] px-5 text-sm font-bold text-[#12141c] hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#c6f24b]">{copy.join}<ArrowUpRight aria-hidden size={16} /></a></section>;
}
