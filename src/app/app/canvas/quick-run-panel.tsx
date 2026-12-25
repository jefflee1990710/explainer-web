'use client';

import { useState } from 'react';
import type { CanvasEdge, CanvasNode, CanvasNodeData } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import type { SaveStatus } from './canvas-topbar';
import { CanvasRunPreview } from './canvas-run-preview';
import { QuickRunSlot } from './quick-run-slot';
import { QuickRunOutput } from './quick-run-output';
import { backgrounds, poseBackground, quickRunPlan } from './quick-run';

const labels: Record<string, string> = {
  model: '模特兒描述', studio: '攝影棚與燈光', headline: '廣告標題', cta: '行動呼籲', feature: '產品賣點',
  dimensions: '尺寸資料', name: '商品名稱', facts: '已確認的商品資料', language: '文案語言',
};
const presets = [
  ['短髮模特兒', 'Adult model with a sleek short bob and neutral shoes'],
  ['長髮模特兒', 'Adult female model with long wavy hair and neutral shoes'],
  ['男模特兒', 'Adult male model with a short haircut and neutral shoes'],
];
const field = 'mt-2 block w-full rounded-lg border border-white/15 bg-[#10141c] p-2 text-sm focus:border-[#c6f24b]';

export function QuickRunPanel({ isZh = true, title, nodes, edges, models, busy, uploading, running, saveStatus, outdated, onChange, setUploading, onFull, onBack, onRun, onStop }: {
  isZh?: boolean; title: string; nodes: CanvasNode[]; edges: CanvasEdge[]; models: CanvasModelSpec[];
  busy: boolean; uploading: boolean; running: boolean; saveStatus: SaveStatus; outdated: ReadonlyMap<string, unknown>;
  onChange: (id: string, patch: Partial<CanvasNodeData>) => void;
  setUploading: (busy: boolean) => void; onFull: () => void; onBack: () => void;
  onRun: (ids: string[], all: boolean) => void; onStop: () => void;
}) {
  const [preview, setPreview] = useState(false);
  const t = (zh:string,en:string) => isZh ? zh : en;
  const { slots, settings, outputs, missing, quote, regenerate } = quickRunPlan(nodes, edges, models);
  const anchor = outputs.find(node => poseBackground(node, edges));
  const background = anchor && poseBackground(anchor, edges);
  const blank = settings.some(n => Object.values(n.data.settings!.vars).some(value => !value.trim()));
  const blocked = busy || uploading || running;
  const ready = !blocked && saveStatus === 'saved' && !missing.length && !blank && !!quote?.ids.length;
  return <div className="h-full overflow-y-auto bg-[#0b0e13] text-white">
    <header className="flex items-center gap-4 border-b border-white/10 px-5 py-4 text-sm">
      <button onClick={onBack} disabled={uploading} className="shrink-0 text-white/60">← {t('我的畫布','My canvases')}</button>
      <h1 className="flex-1 truncate font-semibold">{title}</h1>
      <span className="text-xs text-white/60">{saveStatus === 'saved' ? t('已儲存','Saved') : saveStatus === 'error' ? t('儲存失敗','Save failed') : t('儲存中…','Saving…')}</span>
      <button onClick={onFull} disabled={uploading} className="shrink-0 rounded-lg border border-white/20 px-3 py-2 hover:bg-white/10">{t('完整畫布','Full canvas')}</button>
    </header>
    <main className="mx-auto grid max-w-7xl gap-9 px-5 py-8 md:grid-cols-[minmax(280px,360px)_1fr]">
      <section>
        <h2 className="mb-5 text-xl font-semibold">{t('快速生成','Quick Run')}</h2>
        <fieldset disabled={blocked} className="min-w-0 space-y-4 disabled:opacity-70">
          {slots.map(node => <QuickRunSlot isZh={isZh} key={node.id} node={node} onChange={onChange} setUploading={setUploading} />)}
          {settings.map(({id,data}) => {
            const settings = data.settings!;
            return Object.entries(settings.vars).map(([key,value]) => {
              const update = (next: string) => onChange(id, { settings: { ...settings, vars: { ...settings.vars, [key]: next } } });
              return <div key={`${id}-${key}`}>
                {key === 'model' && <div className="mb-3 flex flex-wrap gap-2">{presets.map(([name,description]) =>
                  <button key={name} aria-pressed={value === description} className="rounded-full border border-white/20 px-3 py-2 text-xs aria-pressed:border-[#c6f24b] aria-pressed:text-[#c6f24b]" onClick={() => update(description)}>{t(name,description.split(' with ')[1] ?? description)}</button>)}</div>}
                <label className="text-sm text-white/80">{t(labels[key] ?? key,key.toUpperCase())}
                  <textarea className={field} rows={2} maxLength={4000} value={value} onChange={event => update(event.target.value)} />
                </label>
              </div>;
            });
          })}
          {anchor && background && <label className="block text-sm text-white/80">{t('定妝照背景','Background')}
            <select className={field} value={background.value} onChange={e => onChange(anchor.id, { prompt: anchor.data.prompt!.replace(background.value, e.target.value) })}>
              {backgrounds.map(b => <option key={b.value} value={b.value}>{t(b.label,b.value)}</option>)}
            </select>
            <span className="mt-2 block text-xs text-white/55">{t('先生成正面定妝照，再用它作為其餘三個姿勢的參考。','The front portrait becomes the reference for the three other poses.')}</span>
          </label>}
        </fieldset>
        <div className="mt-6 space-y-3 border-t border-white/10 pt-5 text-sm" aria-live="polite">
          {running ? <button className="rounded-lg border border-white/20 p-3" onClick={onStop}>{t('生成中 · 停止工作流','Generating · Stop workflow')}</button> : <>
            {quote?.ids.length ? <p>{t('預估','Estimate')} US${quote.estimate.toFixed(4)}{quote.variable ? t(`，另有 ${quote.variable} 項按用量計費或待定價`, ` + ${quote.variable} variable charges`) : ''}</p> : <p>{t('請切換至完整畫布檢查連線。','Check connections in the full canvas.')}</p>}
            <button disabled={!ready} onClick={() => setPreview(true)} className="w-full rounded-xl bg-[#c6f24b] py-3 font-semibold text-black disabled:opacity-40">{regenerate ? t('查看報價並全部重新生成','Review cost & regenerate all') : t('查看報價並生成','Review cost & generate')}</button>
            <p className="text-xs text-white/60">{missing.length ? t(`尚需上傳 ${missing.length} 個檔案。`,`Uploads remaining: ${missing.length}`) : blank ? t('請填妥所有設定。','Complete the settings.') : busy ? t('請等待目前工作完成。','Wait for the current run.') : t('下一步確認執行後才會扣款。','Credits are used only after confirmation.')}</p>
          </>}
        </div>
      </section>
      <section className="min-w-0">
        <h2 className="mb-5 text-xl font-semibold">{t('成品預覽','Results')} · {outputs.length}</h2>
        <div className={`grid gap-4 ${outputs.length > 1 ? 'sm:grid-cols-2' : ''}`}>
          {outputs.map(node => <QuickRunOutput isZh={isZh} key={node.id} node={node} title={title} stale={outdated.has(node.id)} />)}
        </div>
        {nodes.some(n => n.data.status === 'failed') && <p role="alert" className="mt-4 text-sm text-red-300">{t('部分步驟失敗，請查看完整畫布或重新確認報價後重試。','Some steps failed. Check the full canvas or review the quote to retry.')}</p>}
      </section>
    </main>
    {preview && ready && <CanvasRunPreview nodes={nodes} edges={edges} models={models} locked={new Set()} isZh={isZh} quickMode={regenerate ? 'all' : 'reuse'}
      onClose={() => setPreview(false)} onRun={(ids,all) => { setPreview(false); onRun(ids,all); }} />}
  </div>;
}
