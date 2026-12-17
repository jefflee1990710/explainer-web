'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Copy } from 'lucide-react';
import { copyPublicCanvasAction } from '@/presentation/actions/public-canvas';
import { canvasPageHref } from '@/app/app/canvas/canvas-href';

export function CopyCanvasButton({ token, signedIn, isZh }: { token: string; signedIn: boolean; isZh: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const t = (zh: string, en: string) => isZh ? zh : en;
  async function copy() {
    if (!signedIn) {
      router.push(`/sign-in?next=${encodeURIComponent(`/share/canvas/${token}`)}`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const id = await copyPublicCanvasAction(token);
      if (id) { router.push(canvasPageHref(id)); return; }
      setError(t('分享連結已失效。', 'This link is no longer available.'));
    } catch { setError(t('無法複製畫布，請重試。', 'Could not copy the canvas. Please retry.')); }
    setBusy(false);
  }
  return <div className="flex flex-wrap items-center gap-2">
    <span className="text-white/60">{t('副本不含媒體', 'Media excluded from copy')}</span>
    <button type="button" disabled={busy} onClick={copy} className="flex items-center gap-1.5 rounded-lg bg-[#c6f24b] px-3 py-2 font-bold text-black hover:brightness-105 disabled:opacity-60">
      <Copy size={14} />{busy ? t('複製中…', 'Copying…') : t('複製到我的工作區', 'Copy to my workspace')}
    </button>
    {error && <p role="alert" className="text-rose-300">{error}</p>}
  </div>;
}
