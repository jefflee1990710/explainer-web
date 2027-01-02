'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { PixelImage } from './pixel-image';
import { PixelRerunButton } from './pixel-rerun-button';
import { PixelRunButton } from './pixel-run-button';
import { PixelScene } from './pixel-scene';
import { secondary, totalSec, type PixelView } from './pixel-view';

// Edits save as they are typed; only the priced buttons spend credits.
export function PixelDialog({ view, onClose }: { view: PixelView; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { draft: { plan, brief, build }, step, isZh, child } = view;
  const t = (en: string, zh: string) => isZh ? zh : en;
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  const assets = [
    ...plan.characters.map((c, i) => ({ key: `c${i + 1}`, kind: t('Character', '角色'), name: c.name, text: `${c.look} · ${c.anchor}` })),
    { key: 'place', kind: t('Location', '場景'), name: plan.place.name, text: plan.place.layout },
    { key: 'object', kind: t('Key object', '關鍵物件'), name: plan.object.name, text: plan.object.look },
  ];
  const total = step && totalSec(step);
  const over = total !== undefined && total > brief.duration * 1.2;
  const notes = plan.verify.length > 0 || plan.staged || plan.safety;

  return <dialog ref={dialog} aria-label={plan.title} onCancel={onClose}
    onKeyDown={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()}
    onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}
    className="nodrag nopan nowheel fixed inset-0 m-auto h-[92dvh] max-h-[92dvh] w-[1000px] max-w-[95vw] overflow-hidden rounded-2xl border border-white/15 bg-[#10141c] p-0 text-xs text-white shadow-2xl backdrop:bg-black/70">
    <div className="flex h-full flex-col">
      <header className="flex items-start gap-3 border-b border-white/10 px-5 py-4">
        <div className="mr-auto space-y-1">
          <h2 className="text-base font-semibold">{plan.title}</h2>
          <p className="text-white/65">{plan.logline}</p>
          {plan.turn && <p className="text-white/50">{t('Twist: ', '轉折：')}{plan.turn}</p>}
        </div>
        <button type="button" className={secondary} aria-label={t('Close', '關閉')} onClick={onClose}><X className="size-4" /></button>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {assets.map(a => <div key={a.key} className="space-y-1.5 rounded-xl border border-white/10 bg-white/[0.03] p-3">
            {build && <PixelImage node={child(a.key)} ratio="16 / 9" fit="contain" label={a.name} isZh={isZh} />}
            <p className="text-white/50">{a.kind}</p>
            <p className="font-semibold">{a.name}</p>
            <p className="leading-relaxed text-white/60">{a.text}</p>
            <PixelRerunButton view={view} target={a.key} label={t('Redraw', '重畫')} />
          </div>)}
        </div>
        <p className="text-white/55">{build
          ? t('Storyboard panels are for reference only. The video is generated from the start and end frames and your descriptions.', '分鏡僅供參考。影片會按首尾幀和畫面描述生成。')
          : t('This is a free text storyboard. Images and narration are created in the next step.', '這是免費的文字分鏡，圖片和旁白會在下一步生成。')}</p>
        {plan.scenes.map((_, i) => <PixelScene key={i} view={view} index={i} />)}
        {notes && <details className="rounded-xl border border-white/10 p-4 text-white/65">
          <summary className="cursor-pointer font-semibold text-white/85">{t('Check before publishing', '發佈前請檢查')}</summary>
          <div className="mt-2 space-y-2 leading-relaxed">
            {plan.verify.length > 0 && <ul className="list-disc pl-4">{plan.verify.map(v => <li key={v}>{v}</li>)}</ul>}
            {plan.staged && <p>{t('Dramatized: ', '戲劇化處理：')}{plan.staged}</p>}
            {plan.safety && <p>{t('Caution: ', '注意：')}{plan.safety}</p>}
          </div>
        </details>}
      </div>
      <footer className="flex flex-wrap items-center gap-3 border-t border-white/10 px-5 py-3">
        <div className="mr-auto space-y-0.5">
          {step && total !== undefined && <p className={`tabular-nums ${over ? 'text-amber-300' : 'text-white/85'}`} role="status">
            {step.timings.every(s => s.measured) ? t(`Total ${total}s`, `全長 ${total} 秒`) : t(`Estimated ${total}s`, `預計 ${total} 秒`)}
            {over && t(` · over the ${brief.duration}s target`, ` · 超出目標 ${brief.duration} 秒`)}
          </p>}
          {!step && <p role="alert" className="text-rose-300">{t('Every shot needs narration and a picture description.', '每個鏡頭都需要旁白和畫面描述。')}</p>}
          <p className="text-white/50">{t('Edits save automatically.', '修改會自動儲存。')}</p>
        </div>
        <button type="button" className={secondary} onClick={onClose}>{t('Done', '完成')}</button>
        <PixelRunButton view={view} className="w-72" />
      </footer>
    </div>
  </dialog>;
}
