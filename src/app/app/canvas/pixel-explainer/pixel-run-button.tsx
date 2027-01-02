'use client';

import { Loader2, Play } from 'lucide-react';
import { MAX_SCENE_SEC } from '@/service/canvas/core/pixel-explainer/timing';
import { price, primary, runLabel, secondary, type PixelView } from './pixel-view';

// The priced button is the consent for exactly the steps it names.
export function PixelRunButton({ view, className = '' }: { view: PixelView; className?: string }) {
  const { step, isZh, locked, running } = view;
  const t = (en: string, zh: string) => isZh ? zh : en;
  const note = 'text-[11px] leading-snug';
  if (running) return <button type="button" disabled className={`${primary} ${className}`}><Loader2 className="size-4 animate-spin" />{t('Generating…', '生成中…')}</button>;
  if (step?.unmeasured) return <div className={`space-y-1.5 ${className}`}>
    <p className={`${note} text-amber-200`}>{t('Narration length is not available yet.', '尚未取得旁白長度。')}</p>
    <button type="button" disabled={locked} className={`${secondary} w-full`} onClick={view.measure}>{t('Read narration length', '讀取旁白長度')}</button>
  </div>;
  if (step && !step.quote.ids.length && !step.tooLong) return null;
  const long = step?.timings.findIndex(s => s.tooLong) ?? -1;
  return <div className={`space-y-1.5 ${className}`}>
    {long >= 0 && <p role="alert" className={`${note} text-rose-300`}>{t(`Scene ${long + 1} narration is too long. Shorten it to under ${MAX_SCENE_SEC}s.`, `第 ${long + 1} 場旁白太長，請縮短至 ${MAX_SCENE_SEC} 秒以內。`)}</p>}
    {step?.quote.unavailable && <p role="alert" className={`${note} text-rose-300`}>{t('A required model is unavailable right now.', '所需模型暫時無法使用。')}</p>}
    <button type="button" className={`${primary} w-full`} disabled={locked || !step || step.blocked || step.quote.unavailable || !step.quote.ids.length} onClick={() => view.run()}>
      <Play className="size-3.5" />{runLabel(view)}
    </button>
    {step?.stage === 'preview' && step.video.usd > 0 && <p className={`${note} text-center text-white/50`}>
      {t(`Then video ≈ ${price(step.video.usd)}, confirmed separately.`, `之後影片約 ${price(step.video.usd)}，另行確認。`)}
    </p>}
  </div>;
}
