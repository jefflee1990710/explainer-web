'use client';

import { useState } from 'react';
import { NARRATION_LIMIT, VISUAL_LIMIT, type PixelScene as Scene } from '@/service/canvas/core/pixel-explainer/plan';
import { clock, estimateSpeechSec } from '@/service/canvas/core/pixel-explainer/timing';
import { isOutputStale } from '@/service/canvas/core/stale-outputs';
import { ComposedTextarea } from '../nodes/composed-text-field';
import { PixelImage } from './pixel-image';
import { PixelRerunButton } from './pixel-rerun-button';
import { field, price, ratioCss, secondary, shotImage, type PixelView } from './pixel-view';

export function PixelScene({ view, index }: { view: PixelView; index: number }) {
  const { draft: { plan, brief, build }, step, isZh, locked, child } = view;
  const t = (en: string, zh: string) => isZh ? zh : en;
  const [confirming, setConfirming] = useState(false);
  const scene = plan.scenes[index]!, n = index + 1;
  const timing = step?.timings[index];
  const voice = child(`s${n}-voice`), video = child(`s${n}-video`);
  const ratio = ratioCss(brief.aspectRatio);
  const update = (shot: number, patch: Partial<Scene['shots'][number]>) => view.edit({ ...plan,
    scenes: plan.scenes.map((s, i) => i !== index ? s : { ...s, shots: s.shots.map((old, k) => k === shot ? { ...old, ...patch } : old) }) });

  const finalize = view.finalize(`s${n}-video`);
  // The replaced line becomes an alternative, so the swap can be undone.
  const swapHook = (hook: string) => view.edit({ ...plan, altHooks: plan.altHooks.map(h => h === hook ? scene.shots[0]!.narration : h).filter(h => h.trim()),
    scenes: plan.scenes.map((s, i) => i ? s : { ...s, shots: s.shots.map((old, k) => k ? old : { ...old, narration: hook }) }) });

  return <section className="space-y-3 rounded-xl border border-white/10 bg-white/[0.03] p-4" aria-label={scene.title}>
    <header className="flex flex-wrap items-center gap-2">
      <h3 className="text-sm font-semibold">{t(`Scene ${n}`, `第 ${n} 場`)} · {scene.title}</h3>
      {timing && <span className={`tabular-nums ${timing.tooLong ? 'text-rose-300' : 'text-white/55'}`}>
        {timing.measured ? t(`${timing.seconds}s`, `${timing.seconds} 秒`) : t(`≈ ${timing.seconds}s`, `約 ${timing.seconds} 秒`)}
        {timing.tooLong && t(' · too long', ' · 太長')}
      </span>}
      <span className="ml-auto flex flex-wrap gap-1.5">
        <PixelRerunButton view={view} target={`s${n}-board`} label={t('Redraw storyboard', '重畫分鏡')} />
        <PixelRerunButton view={view} target={`s${n}-start`} label={t('Redraw frames', '重畫首尾幀')} />
        {scene.join === 'chain' && index > 0 && <PixelRerunButton view={view} target={`s${n}-end`} label={t('Redraw end frame', '重畫尾幀')} />}
        <PixelRerunButton view={view} target={`s${n}-voice`} label={t('Re-record', '重錄旁白')} />
      </span>
    </header>
    <p className="text-white/60">{scene.context}</p>
    {voice?.data.outputUrl && <audio key={voice.data.outputUrl} src={voice.data.outputUrl} controls preload="none"
      aria-label={t(`Scene ${n} narration`, `第 ${n} 場旁白`)} className={`h-8 w-full max-w-sm ${isOutputStale(voice.data) ? 'opacity-50' : ''}`} />}
    <ol className="space-y-3">
      {scene.shots.map((shot, k) => {
        const image = shotImage(view, index, k);
        const name = t(`Shot ${k + 1}`, `鏡頭 ${k + 1}`);
        return <li key={k} className={`grid items-start gap-3 ${!build ? '' : brief.aspectRatio === '16:9' ? 'sm:grid-cols-[200px_minmax(0,1fr)]' : 'sm:grid-cols-[120px_minmax(0,1fr)]'}`}>
          {build && <div className="max-w-[200px]"><PixelImage node={image?.node} cell={image?.cell} ratio={ratio} label={name} isZh={isZh}
            tag={image?.frame === 'start' ? t('Start frame', '首幀') : image?.frame === 'end' ? t('End frame', '尾幀') : undefined} /></div>}
          <div className="grid gap-2 md:grid-cols-2">
            <p className="text-white/70 tabular-nums md:col-span-2">{name} · {timing ? `${clock(timing.cuts[k]!)}–${clock(timing.cuts[k + 1]!)}` : `≈ ${estimateSpeechSec(shot.narration, brief.language).toFixed(1)}s`}</p>
            {([['narration', t('Narration', '旁白'), NARRATION_LIMIT], ['visual', t('Picture', '畫面'), VISUAL_LIMIT]] as const).map(([key, label, max]) =>
              <label key={key} className="grid content-start gap-1 text-white/55">{label}
                <ComposedTextarea rows={4} maxLength={max} disabled={locked} aria-label={`${t(`Scene ${n}`, `第 ${n} 場`)} ${name} ${label}`}
                  aria-invalid={!shot[key].trim()} className={`${field} resize-y text-xs leading-relaxed aria-[invalid=true]:border-rose-400`}
                  value={shot[key]} onValue={value => update(k, { [key]: value })} />
              </label>)}
            {index === 0 && k === 0 && plan.altHooks.length > 0 && !locked && <div className="flex flex-wrap items-center gap-1.5 md:col-span-2">
              <span className="text-white/50">{t('Other hooks', '其他開場')}</span>
              {plan.altHooks.map(hook => <button key={hook} type="button" className={`${secondary} text-left`} onClick={() => swapHook(hook)}>{hook}</button>)}
            </div>}
          </div>
        </li>;
      })}
    </ol>
    {video?.data.outputUrl && <div className="flex flex-wrap items-end gap-3 border-t border-white/10 pt-3">
      <video key={video.data.outputUrl} src={video.data.outputUrl} controls playsInline preload="metadata" aria-label={t(`Scene ${n} video`, `第 ${n} 場影片`)}
        className={`max-h-64 rounded-lg bg-black ${isOutputStale(video.data) ? 'opacity-50' : ''}`} style={{ aspectRatio: ratio }} />
      <div className="min-w-[200px] flex-1 space-y-2">
        {scene.checks.length > 0 && <div className="text-white/60"><p className="mb-1 text-white/80">{t('Check this clip', '檢查這段影片')}</p>
          <ul className="list-disc space-y-0.5 pl-4">{scene.checks.map(c => <li key={c}>{c}</li>)}</ul></div>}
        <div className="flex flex-wrap gap-1.5">
          <PixelRerunButton view={view} target={`s${n}-video`} label={t('Regenerate clip', '重新生成片段')} />
          {finalize && !confirming && <button type="button" disabled={locked} className={secondary} onClick={() => setConfirming(true)}>
            {t('Finalize at 1080p', '定稿為 1080p')} · {price(finalize.usd)}</button>}
          {finalize && confirming && <>
            <button type="button" disabled={locked} className={secondary} onClick={finalize.confirm}>
              {t(`Confirm ${price(finalize.usd)}`, `確認支付 ${price(finalize.usd)}`)}</button>
            <button type="button" className={secondary} onClick={() => setConfirming(false)}>{t('Cancel', '取消')}</button>
          </>}
        </div>
      </div>
    </div>}
  </section>;
}
