'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { useI18n } from './i18n-provider';
import { TELEGRAM_COMMUNITY_URL, telegramCopy } from './telegram-community-copy';
import { TelegramCommunityPopup } from './telegram-community-popup';

export function TelegramCommunityBanner() {
  const { locale } = useI18n();
  const copy = telegramCopy(locale);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try { if (sessionStorage.getItem('scro-telegram-banner-hidden')) setHidden(true); } catch { /* Session storage is optional. */ }
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  function dismiss() {
    setHidden(true);
    try {
      sessionStorage.setItem('scro-telegram-banner-hidden', '1');
      localStorage.setItem('scro-telegram-invite-until', String(Date.now() + 7 * 86400000));
    } catch { /* Dismiss remains available without storage. */ }
  }
  return <>{!hidden && <aside aria-label="Scro Telegram community" className="relative border-b border-[#c6f24b]/20 bg-[#c6f24b] text-[#12141c]"><div className="mx-auto flex min-h-11 max-w-7xl flex-wrap items-center justify-center gap-x-4 gap-y-1 py-2 pl-4 pr-14 text-center text-xs sm:text-sm"><span>{copy.banner}</span><a href={TELEGRAM_COMMUNITY_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1 rounded font-bold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2">{copy.join}<ArrowUpRight aria-hidden size={14} /></a></div><button type="button" onClick={dismiss} aria-label={copy.close} className="absolute right-1 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full hover:bg-black/10 focus-visible:outline-2"><X aria-hidden size={16} /></button></aside>}<TelegramCommunityPopup /></>;
}
