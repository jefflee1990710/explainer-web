'use client';

import { useState } from 'react';
import type { CanvasSequence } from '@/model/canvas-sequence';
import type { planSequenceEdit } from '@/presentation/actions/sequence-ai';
import { compileSequenceEdit, type SequenceEditPlan } from '@/service/canvas/core/sequence/edit-plan';
import type { SequenceSource } from './use-sequence-sources';

type Props = {
  canvasId: string; nodeId: string; seq: CanvasSequence; captionsText: string;
  sources: Record<string, SequenceSource>; totalSec: number; region: [number, number];
  base: string; isZh: boolean; disabled: boolean; previewing: boolean;
  planEdit: typeof planSequenceEdit; onRegion: (range: [number, number]) => void;
  onPreview: (next?: CanvasSequence) => void; onApply: (next: CanvasSequence) => void;
};

export function SequenceAiPanel({ canvasId, nodeId, seq, captionsText, sources, totalSec, region, base, isZh,
  disabled, previewing, planEdit, onRegion, onPreview, onApply }: Props) {
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [proposal, setProposal] = useState<{ base: string; plan: SequenceEditPlan; next: CanvasSequence; auto: boolean; range: [number, number] }>();
  const t = (zh: string, en: string) => isZh ? zh : en;
  const button = 'cursor-pointer rounded border border-white/15 px-2 py-1.5 hover:bg-white/10 disabled:cursor-default disabled:opacity-40';
  const primary = `${button} bg-[#c6f24b] font-bold text-[#11141b] hover:bg-[#dcff82]`;
  async function request(auto: boolean) {
    setBusy(true);
    setError('');
    const range: [number, number] = auto ? [0, totalSec] : region;
    const input = { canvasId, nodeId, seq, instruction, auto, startSec: range[0], endSec: range[1] };
    try {
      const result = await planEdit(input);
      if ('error' in result) return setError(result.error);
      const durations: Record<string, number> = {};
      const kinds: Record<string, string> = {};
      for (const [ref, source] of Object.entries(sources)) {
        kinds[ref] = source.kind;
        if (source.durationSec) durations[ref] = source.durationSec;
      }
      const compiled = compileSequenceEdit({ ...input, plan: result.plan, durations, kinds, captionsText });
      if ('error' in compiled) return setError(compiled.error);
      setProposal({ base, plan: result.plan, next: compiled.seq, auto, range });
    } catch {
      setError(t('無法儲存或取得計劃，請重試。', 'Could not save or plan this edit. Please retry.'));
    } finally { setBusy(false); }
  }
  if (proposal) {
    const { plan, next, range, auto } = proposal;
    // Never apply a reply against changed media, captions or timeline data.
    const stale = proposal.base !== base || (!auto && range.some((v, i) => v !== region[i]));
    const changes = [
      ...(plan.highlights ?? []).map(c => ({ ...c, label: `${t('保留', 'Keep')} · ${c.title}` })),
      ...(plan.effects ?? []).map(c => ({ ...c, label: c.kind })),
      ...(plan.titles ?? []).map(c => ({ ...c, label: c.text })),
      ...[...(plan.broll ?? []), ...(plan.sounds ?? [])].map(c => ({ ...c, label: sources[c.ref]?.label ?? c.ref })),
    ].sort((a, b) => a.startSec - b.startSec);
    return <div className="space-y-2 break-words text-xs text-white/80">
      <strong className="text-[#c6f24b]">{previewing ? t('預覽草稿', 'Draft preview') : t('原版', 'Original')} · {auto ? 'Auto' : `${range[0].toFixed(2)}–${range[1].toFixed(2)}s`}</strong>
      {stale ? <p role="alert">{t('時間軸、選區或素材已更新，請重新規劃。', 'Timeline, selection or media changed. Please replan.')}</p> : <>
        <p>{plan.summary}</p>
        <div className="flex flex-wrap gap-1">
          <button type="button" className={button} onClick={() => onPreview(previewing ? undefined : next)}>{previewing ? t('看原版', 'Original') : t('預覽修改', 'Preview changes')}</button>
          <button type="button" className={primary} disabled={disabled} onClick={() => { onApply(next); setProposal(undefined); }}>{t('套用', 'Apply')}</button>
        </div>
        <p className="text-white/50">{t('原時間軸秒數', 'Original timeline seconds')}</p>
        {changes.map((c, i) => <p key={i}><span className="font-mono">{c.startSec.toFixed(2)}–{c.endSec.toFixed(2)}</span> · {c.label}</p>)}
        {!!plan.beatCuts?.length && <p>{t('節拍切點', 'Beat cuts')} · {plan.beatCuts.join(', ')}s</p>}
      </>}
      <button type="button" className={button} onClick={() => { onPreview(); setProposal(undefined); }}>{t('捨棄草稿', 'Discard draft')}</button>
    </div>;
  }
  return <div className="space-y-2 text-xs text-white/80">
    <p>{t('拖曳上方時間尺選區，或輸入起訖秒數。', 'Drag on the ruler or enter start and end seconds.')}</p>
    <div className="flex gap-2">{region.map((value, i) => <label className="min-w-0" key={i}>
      {i ? t('結束', 'End') : t('開始', 'Start')}
      <input type="number" min={0} max={totalSec} step="0.01" disabled={busy} value={Number(value.toFixed(3))}
        className="mt-1 w-full rounded bg-white/10 p-1.5" onChange={e => {
          const v = Math.min(totalSec, Math.max(0, Number(e.target.value)));
          onRegion(i ? [region[0], v] : [v, region[1]]);
        }} />
    </label>)}</div>
    <textarea className="w-full rounded bg-white/10 p-2" rows={2} maxLength={2000} disabled={busy} value={instruction}
      aria-label={t('剪輯指示', 'Editing instructions')} placeholder={t('例如：放大講者，加上重點標題', 'Zoom in and add a headline')} onChange={e => setInstruction(e.target.value)} />
    <div className="grid gap-2">
      <button type="button" className={button} disabled={busy || disabled || region[0] >= region[1] || !instruction.trim()} onClick={() => request(false)}>{t('Ask AI · 只加在選區內', 'Ask AI · selection only')}</button>
      <button type="button" className={primary} disabled={busy || disabled} onClick={() => request(true)}>{t('自動剪輯 · 全片', 'Auto Editor · full timeline')}</button>
    </div>
    <p role="status">{busy ? t('正在分析素材…', 'Analyzing media…') : disabled ? t('需要已知片長且可編輯的時間軸。', 'Requires a valid, idle timeline with known duration.') : t('自動剪輯可留空指示。套用前不修改原片。', 'Instructions optional for Auto. Nothing changes until Apply.')}</p>
    {error && <p role="alert" className="text-amber-300">{error}</p>}
  </div>;
}
