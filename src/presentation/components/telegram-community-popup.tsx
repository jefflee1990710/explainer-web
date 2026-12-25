'use client';

import { useEffect, useRef } from 'react';
import { Send, X } from 'lucide-react';
import { useI18n } from './i18n-provider';
import { TELEGRAM_COMMUNITY_URL, telegramCopy } from './telegram-community-copy';

const KEY = 'scro-telegram-invite-until';
const WEEK = 7 * 24 * 60 * 60 * 1000;
export function TelegramCommunityPopup() {
  const { locale } = useI18n();
  const copy = telegramCopy(locale);
  const dialog = useRef<HTMLDialogElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  function dismiss() {
    try { localStorage.setItem(KEY, String(Date.now() + WEEK)); } catch { /* Storage may be unavailable in private browsing. */ }
    dialog.current?.close();
  }
  useEffect(() => {
    // Delay once per week; never interrupt another dialog or a focused form field.
    try { if (Number(localStorage.getItem(KEY)) > Date.now()) return; } catch { /* A blocked store must not break the page. */ }
    const timer = window.setTimeout(() => {
      try { if (Number(localStorage.getItem(KEY)) > Date.now()) return; } catch { /* Recheck dismissal from the banner or another tab. */ }
      if (document.visibilityState !== 'visible' || document.querySelector('dialog[open]') || document.activeElement?.matches('input, textarea, select, [contenteditable="true"]')) return;
      previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      try { localStorage.setItem(KEY, String(Date.now() + WEEK)); } catch { /* Best-effort frequency cap. */ }
      dialog.current?.showModal();
    }, 20000);
    return () => window.clearTimeout(timer);
  }, []);
  return <dialog ref={dialog} aria-labelledby="telegram-invite-title" onCancel={event => { event.preventDefault(); dismiss(); }} onClose={() => previousFocus.current?.focus()} onClick={event => { if (event.target === event.currentTarget) dismiss(); }} className="m-auto w-[min(92vw,28rem)] max-h-[90dvh] overflow-y-auto rounded-3xl border border-white/15 bg-[#12141c] p-7 text-white shadow-2xl backdrop:bg-black/65"><button autoFocus type="button" onClick={dismiss} aria-label={copy.close} className="absolute right-3 top-3 flex size-11 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-[#c6f24b]"><X aria-hidden size={19} /></button><Send aria-hidden className="mb-6 mt-2 size-9 text-[#c6f24b]" /><p className="text-sm text-zinc-400">Scro × Telegram</p><h2 id="telegram-invite-title" className="mt-2 max-w-xs text-2xl font-bold tracking-tight">{copy.title}</h2><p className="mt-4 text-sm leading-7 text-zinc-300">{copy.body}</p><a href={TELEGRAM_COMMUNITY_URL} onClick={dismiss} target="_blank" rel="noopener noreferrer" className="mt-7 flex min-h-12 items-center justify-center rounded-full bg-[#c6f24b] px-5 text-sm font-bold text-[#12141c] hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">{copy.join}</a><button type="button" onClick={dismiss} className="mt-2 min-h-11 w-full rounded-full text-sm text-zinc-400 hover:text-white focus-visible:outline-2 focus-visible:outline-[#c6f24b]">{copy.later}</button></dialog>;
}
