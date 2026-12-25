'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { copyPlazaAction } from '@/presentation/actions/canvas-plaza';
import { canvasPageHref } from '@/app/app/canvas/canvas-href';
import type { CommerceLocale } from '@/service/canvas/commerce/catalog';

const labels = {
  en: ['Quick Run', 'Open full canvas', 'Creating your copy…', 'Could not copy this template. Refresh and try again.', 'Sign in to continue'],
  'zh-Hant': ['快速使用', '開啟完整畫布', '正在建立副本…', '無法複製，請重新整理再試。', '登入後繼續'],
  'zh-Hans': ['快速使用', '打开完整画布', '正在创建副本…', '无法复制，请刷新后重试。', '登录后继续'],
};

type Props = { id: string; version: string; signedIn: boolean; locale: CommerceLocale; path: string };
export function GuideActions({ id, version, signedIn, locale, path }: Props) {
  const router = useRouter();
  const [status, setStatus] = useState<'idle'|'quick'|'full'|'error'>('idle');
  const [quick, full, copying, error, login] = labels[locale];
  const busy = status === 'quick' || status === 'full';
  // Copy only on explicit clicks. A sign-in callback or a crawler must never create a project.
  async function launch(mode: 'quick'|'full') {
    if (busy) return;
    if (!signedIn) {
      router.push(`/sign-in?next=${encodeURIComponent(path + '#start')}`);
      return;
    }
    setStatus(mode);
    try {
      const project = await copyPlazaAction(id, version);
      router.push(canvasPageHref(project, { hl: locale, quick: mode === 'quick' ? '1' : undefined }));
    } catch { setStatus('error'); }
  }
  return <div id="start" className="mt-6 scroll-mt-28">
    <div className="flex flex-wrap gap-3">
      <button disabled={busy} onClick={() => launch('quick')} className="cursor-pointer rounded-full bg-[#A3FF47] px-6 py-3 font-bold text-black hover:brightness-95 disabled:opacity-60">{status === 'quick' ? copying : quick}</button>
      <button disabled={busy} onClick={() => launch('full')} className="cursor-pointer rounded-full border border-white/25 px-6 py-3 font-semibold hover:bg-white/10 disabled:opacity-60">{status === 'full' ? copying : full}</button>
    </div>
    {!signedIn && <p className="mt-2 text-sm text-zinc-400">{login}</p>}
    {status === 'error' && <p role="alert" className="mt-3 text-rose-300">{error}</p>}
  </div>;
}
