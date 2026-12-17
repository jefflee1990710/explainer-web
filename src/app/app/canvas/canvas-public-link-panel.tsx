'use client';

import { useEffect, useState } from 'react';
import { Copy, Globe } from 'lucide-react';
import { publicCanvasLinkAction } from '@/presentation/actions/public-canvas';

export function CanvasPublicLinkPanel({ canvasId, isZh }: { canvasId: string; isZh: boolean }) {
  const t = (zh: string, en: string) => isZh ? zh : en;
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let active = true;
    publicCanvasLinkAction(canvasId, 'get').then(path => {
      if (active) setLink(path ? window.location.origin + path : '');
    }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [canvasId]);

  async function toggle() {
    setBusy(true);
    setCopied(false);
    setError(false);
    try {
      const path = await publicCanvasLinkAction(canvasId, link ? 'disable' : 'enable');
      setLink(path ? window.location.origin + path : '');
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  return <section className="mt-4 space-y-2 rounded-xl border border-white/10 bg-white/[.03] p-3 text-xs">
    <div className="flex items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 font-semibold"><Globe size={15} />{t('公開連結', 'Public link')}</h3>
      <button type="button" disabled={busy} onClick={toggle} className="rounded-lg border border-white/15 px-3 py-1.5 hover:bg-white/10 disabled:opacity-50">
        {busy ? '…' : link ? t('停用連結', 'Disable link') : t('建立公開連結', 'Create public link')}
      </button>
    </div>
    <p className="leading-5 text-white/60">{t('任何取得連結的人都能查看最新儲存的提示詞、設定和媒體預覽。登入後可複製畫布，副本不含媒體。', 'Anyone with the link can view the latest saved prompts, settings and media previews. Signed-in visitors can copy the canvas without media.')}</p>
    {link && <div className="flex gap-2">
      <input readOnly aria-label={t('公開連結', 'Public link')} value={link} onFocus={e => e.target.select()} className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/25 px-2" />
      <button type="button" disabled={busy} onClick={async () => {
        try { await navigator.clipboard.writeText(link); setCopied(true); setError(false); }
        catch { setError(true); }
      }} className="flex items-center gap-1 rounded-lg bg-[#c6f24b] px-3 py-2 font-bold text-black disabled:opacity-50">
        <Copy size={13} />{copied ? t('已複製', 'Copied') : t('複製連結', 'Copy link')}
      </button>
    </div>}
    {error && <p role="alert" className="text-rose-300">{t('操作失敗，請重試或手動複製連結。', 'Please retry or copy the link manually.')}</p>}
  </section>;
}
