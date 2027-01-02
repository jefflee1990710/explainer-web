'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Gamepad2, Loader2, NotebookPen, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { estimateCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';
import { childId, draftBuild, pixelStep, type PixelStep } from '@/service/canvas/core/pixel-explainer/graph';
import { needsReplan, readPixelDraft, readPixelSettings, type PixelDraft } from '@/service/canvas/core/pixel-explainer/plan';
import { isOutputStale } from '@/service/canvas/core/stale-outputs';
import { determineNodeExecutionDecision, isBusyStatus } from '@/service/canvas/core/upstream';
import { formatCanvasJobError } from '../format-canvas-job-error';
import { ComposedTextarea } from '../nodes/composed-text-field';
import { CopyNodeButton } from '../nodes/copy-node-button';
import { ModelNodeCardPreview } from '../nodes/model-node-card-preview';
import type { ModelNodeCardView } from '../nodes/model-node-card-view';
import { NodeTitle } from '../nodes/node-title';
import { useCanvasNodeActions } from '../nodes/port-colors';
import { PixelDialog } from './pixel-dialog';
import { PixelIdeas } from './pixel-ideas';
import { PixelImage } from './pixel-image';
import { PixelRunButton } from './pixel-run-button';
import { PixelSettings } from './pixel-settings';
import { childLookup, field, primary, ratioCss, secondary, shotImage, totalSec, type PixelView } from './pixel-view';

type Props = Pick<ModelNodeCardView, 'id' | 'data' | 'selected' | 'isZh' | 'onUpdateNodeData' | 'onDeleteNode'>;

export function PixelExplainerCard({ id, data, selected, isZh, onUpdateNodeData, onDeleteNode }: Props) {
  const { pixelExplainer: actions, readOnly, nodes, catalog, locale, flowNodeIds, onFinalizeDraft, onOpenTimeline, onOpenLightbox, projectTitle } = useCanvasNodeActions();
  const t = (en: string, zh: string) => isZh ? zh : en;
  const [planning, setPlanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [open, setOpen] = useState(false);
  const [confirmReplan, setConfirmReplan] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [error, setError] = useState<string>();

  const saved = data.toolParams?.pixel;
  const draft = useMemo(() => readPixelDraft(id, { toolParams: { pixel: saved } }), [id, saved]);
  const settings = readPixelSettings(data, locale);
  const settingsKey = JSON.stringify(settings);
  const prefix = draft?.build?.prefix;
  // Only this card's children affect its quote, so ignore edits elsewhere on the canvas.
  const owned = prefix ? nodes.filter(n => n.id.startsWith(`${prefix}-`)) : [];
  const [children, setChildren] = useState(owned);
  if (children.length !== owned.length || children.some((n, i) => n.id !== owned[i]!.id || n.data !== owned[i]!.data)) setChildren(owned);

  const { step, rerunStep } = useMemo(() => {
    const parsed = JSON.parse(settingsKey);
    // Syncing rebuilds the internal wires, so the children alone are enough to quote.
    const compute = (rerun?: string) => draft && pixelStep({ nodes: children, edges: [] }, draft, parsed, draft.build ?? draftBuild(id), catalog, isZh, rerun);
    const cache = new Map<string, PixelStep | undefined>();
    return { step: compute(), rerunStep: (key: string) => {
      if (!cache.has(key)) cache.set(key, compute(childId(prefix!, key)));
      return cache.get(key);
    } };
  }, [draft, settingsKey, children, id, prefix, catalog, isZh]);

  const running = starting || Boolean(step?.busy) || children.some(n => isBusyStatus(n.data.status) || flowNodeIds?.has(n.id));
  const locked = Boolean(readOnly) || !actions || planning || running;
  const save = (patch: Record<string, unknown>) => onUpdateNodeData(id, { toolParams: { ...data.toolParams, ...patch } });

  const measured = useRef('');
  const missing = step?.unmeasured && !running ? children.filter(n => n.id.endsWith('-voice')).map(n => n.data.outputUrl).join() : '';
  useEffect(() => {
    if (!missing || !actions || measured.current === missing) return;
    measured.current = missing;
    void actions.measure(id).then(setError);
  }, [missing, actions, id]);

  const plan = async () => {
    setConfirmReplan(false);
    setPlanning(true);
    setError(undefined);
    try { setError(await actions?.plan(id)); } finally { setPlanning(false); }
  };
  const suggest = async () => {
    setError(undefined);
    const ideas = await actions!.suggest(id);
    if (typeof ideas === 'string') { setError(ideas); return; }
    return ideas;
  };

  const view: PixelView | undefined = draft && (() => {
    const child = childLookup(draft, step, children);
    return {
      draft, step, isZh, locked, running, child,
      edit: next => save({ pixel: { ...draft, plan: next } satisfies PixelDraft }),
      measure: () => { setError(undefined); void actions?.measure(id).then(setError); },
      // Single reruns wait until pending edits in that stage have been generated.
      rerunQuote: key => {
        const node = child(key);
        if (!node || !step || !actions || determineNodeExecutionDecision(node) !== 'reuse') return;
        if (step.preview.ids.length || (step.sync.video.includes(node.id) && step.quote.ids.length)) return;
        const quote = rerunStep(key)?.quote;
        return quote?.ids.length && !quote.unavailable ? quote : undefined;
      },
      run: key => {
        const next = key ? rerunStep(key) : step;
        if (!next || !actions) return;
        // Close the modal so budget prompts and errors stay visible.
        setOpen(false);
        setStarting(true);
        setError(undefined);
        void actions.run(id, { stage: next.stage, count: next.quote.ids.length, usd: next.quote.usd, ...(key ? { rerun: childId(prefix!, key) } : {}) })
          .then(setError).finally(() => setStarting(false));
      },
      finalize: key => {
        const node = child(key), take = node?.data.klingDraft, spec = catalog.find(s => s.id === node?.data.modelId);
        if (!node || !take || !spec || !onFinalizeDraft || take.jobId !== node.data.lastJobId || determineNodeExecutionDecision(node) !== 'reuse') return;
        const usd = estimateCanvasModelCostUsd(spec, { resolution: '1080p', durationSeconds: take.seconds });
        return { usd, confirm: () => { setOpen(false); onFinalizeDraft(node.id, { jobId: take.jobId, confirmedUsd: usd }); } };
      },
    };
  })();

  const alert = error && <p role="alert" className="text-[11px] leading-snug text-rose-300">{error}</p>;

  const brief = <div className="space-y-2">
    <label className="nodrag nopan grid gap-1 text-[11px] text-white/65">{t('Topic or script', '主題或講稿')}
      <ComposedTextarea rows={3} maxLength={3000} disabled={locked} className={`${field} nowheel resize-none`} value={data.prompt ?? ''}
        placeholder={t('For example: Why don’t zippers open by themselves?', '例如：為什麼拉鍊不會自己鬆開？')}
        onValue={prompt => onUpdateNodeData(id, { prompt })} />
    </label>
    {!draft && actions && <PixelIdeas isZh={isZh} disabled={locked} suggest={suggest} onPick={prompt => onUpdateNodeData(id, { prompt })} />}
    <PixelSettings settings={settings} isZh={isZh} disabled={locked} onChange={save} />
  </div>;

  const planButton = (label: string, style: string) => <button type="button" className={`${style} w-full`} disabled={locked || !settings.topic}
    onClick={() => draft ? setConfirmReplan(true) : void plan()}>
    {planning ? <Loader2 className="size-3.5 animate-spin" /> : draft ? <RefreshCw className="size-3.5" /> : <Sparkles className="size-3.5" />}
    {planning ? t('Writing storyboard…', '正在編寫分鏡…') : label}
  </button>;

  const final = view?.child('final');
  const finalSpec = final && catalog.find(s => s.id === final.data.modelId);
  const failed = children.filter(n => n.data.status === 'failed');
  const done = children.filter(n => determineNodeExecutionDecision(n) === 'reuse').length;
  const stale = draft && needsReplan(draft, settings);
  const groupOpen = prefix ? actions?.groupOpen(id) : undefined;

  return <div className={`w-[312px] space-y-3 rounded-[16px] border bg-[#12161f]/95 p-3.5 text-white shadow-xl ${selected ? 'border-[#c6f24b]' : 'border-white/10'}`}>
    <div className="flex items-center gap-2">
      <Gamepad2 className="size-4 text-[#c6f24b]" />
      <NodeTitle label={data.label} subtitle={t('8-bit explainer', '8-bit 解說影片')} disabled={locked} onRename={label => onUpdateNodeData(id, { label })} />
      <CopyNodeButton />
      <button type="button" aria-label={t('Remove', '移除')} disabled={locked} onClick={() => onDeleteNode(id)}
        className="nodrag cursor-pointer rounded-md p-1 text-white/50 hover:text-rose-300 disabled:opacity-40"><Trash2 className="size-3.5" /></button>
    </div>

    {!draft || !view ? <>
      {brief}
      {alert}
      {planButton(t('Plan storyboard · Free', '免費規劃分鏡'), primary)}
    </> : <>
      <div className="space-y-1">
        <p className="text-sm font-semibold leading-snug">{draft.plan.title}</p>
        <p className="text-[11px] leading-snug text-white/60">{draft.plan.logline}</p>
        <p className="text-[11px] text-white/45">{[draft.plan.characters.map(c => c.name).join(', '), draft.plan.place.name,
          step && `${step.timings.every(s => s.measured) ? '' : '≈ '}${totalSec(step)}s`, draft.brief.aspectRatio].filter(Boolean).join(' · ')}</p>
      </div>

      {final?.data.outputUrl && finalSpec && <ModelNodeCardPreview data={final.data} spec={finalSpec} isZh={isZh} projectTitle={projectTitle}
        onOpenLightbox={onOpenLightbox} displayName={draft.plan.title} isBusy={isBusyStatus(final.data.status)} outdated={isOutputStale(final.data) ? 'inputs' : undefined} />}

      {!(final?.data.outputUrl && !isOutputStale(final.data)) && <ol className="space-y-1.5">
        {draft.plan.scenes.map((scene, i) => <li key={i} className="space-y-1 text-[11px] text-white/70">
          <p className="flex gap-2"><span className="truncate">{i + 1}. {scene.title}</span>
            {step && <span className={`ml-auto shrink-0 tabular-nums ${step.timings[i]!.tooLong ? 'text-rose-300' : 'text-white/45'}`}>{step.timings[i]!.seconds}s</span>}</p>
          {prefix && <button type="button" aria-label={t(`Open scene ${i + 1}`, `開啟第 ${i + 1} 場`)} onClick={() => setOpen(true)} className="nodrag grid w-full cursor-pointer grid-cols-4 gap-1">
            {scene.shots.map((_, k) => { const image = shotImage(view, i, k);
              return <PixelImage key={k} compact node={image?.node} cell={image?.cell} ratio={ratioCss(draft.brief.aspectRatio)} label={`${i + 1}.${k + 1}`} isZh={isZh} />; })}
          </button>}
        </li>)}
      </ol>}

      {running && children.length > 0 && <div role="status" className="space-y-1 text-[11px] text-white/65">
        <p className="tabular-nums">{t(`${done} of ${children.length} steps done`, `已完成 ${done}/${children.length} 個步驟`)}</p>
        <div className="h-1 overflow-hidden rounded bg-white/10"><div className="h-full bg-[#c6f24b] transition-all" style={{ width: `${done / children.length * 100}%` }} /></div>
      </div>}
      {!running && failed.length > 0 && <p role="alert" className="text-[11px] leading-snug text-rose-300">
        {failed[0]!.data.label}: {formatCanvasJobError(failed[0]!.data.modelId, failed[0]!.data.lastError, isZh, failed[0]!.data.lastJobId, failed[0]!.data.lastCostUsd)}
        {failed.length > 1 && t(` (+${failed.length - 1} more)`, `（另有 ${failed.length - 1} 個失敗）`)}
      </p>}

      <details open={showSettings || stale} onToggle={e => setShowSettings(e.currentTarget.open)} className="nodrag nopan text-[11px] text-white/65">
        <summary className="cursor-pointer hover:text-white">{t('Settings', '設定')}</summary>
        <div className="mt-2 space-y-2">{brief}{!stale && !confirmReplan && planButton(t('Replan', '重新規劃'), secondary)}</div>
      </details>
      {stale && !confirmReplan && <div className="space-y-1.5">
        <p className="text-[11px] text-amber-200">{t('The brief changed. Replan to use it.', '主題或設定已變更，重新規劃後才會套用。')}</p>
        {planButton(t('Replan', '重新規劃'), secondary)}
      </div>}
      {confirmReplan && <div className="space-y-1.5 rounded-lg border border-amber-400/35 bg-amber-500/10 p-2 text-[11px] text-amber-100">
        <p>{prefix ? t('Replace this storyboard? Generated nodes stay on the canvas, and the new plan starts from scratch.', '取代目前的分鏡？已生成的節點會留在畫布上，新分鏡會從頭生成。')
          : t('Replace this storyboard and your edits?', '取代目前的分鏡和修改？')}</p>
        <div className="flex gap-1.5">
          <button type="button" className={secondary} onClick={() => void plan()}>{t('Replace', '取代')}</button>
          <button type="button" className={secondary} onClick={() => setConfirmReplan(false)}>{t('Cancel', '取消')}</button>
        </div>
      </div>}

      <button type="button" className={`${secondary} w-full`} onClick={() => setOpen(true)}>
        <NotebookPen className="size-3.5" />{locked ? t('View storyboard', '查看分鏡') : t('View & edit storyboard', '查看及編輯分鏡')}
      </button>
      {alert}
      {actions && <PixelRunButton view={view} />}
      {(groupOpen !== undefined || (final && onOpenTimeline)) && <div className="nodrag flex justify-between text-[11px] text-white/50">
        {groupOpen !== undefined && <button type="button" className="cursor-pointer hover:text-white" onClick={() => actions!.toggleGroup(id)}>
          {groupOpen ? t('Hide nodes', '收起節點') : t(`Show ${children.length} nodes`, `展開 ${children.length} 個節點`)}</button>}
        {final && onOpenTimeline && <button type="button" className="ml-auto cursor-pointer hover:text-white" onClick={() => onOpenTimeline(final.id)}>{t('Open timeline', '開啟時間軸')}</button>}
      </div>}
      {open && createPortal(<PixelDialog view={view} onClose={() => setOpen(false)} />, document.body)}
    </>}
  </div>;
}
