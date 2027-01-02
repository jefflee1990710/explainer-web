"use client";

import { SEQUENCE_LIMITS, type CanvasSequence, type SequenceEffect } from '@/model/canvas-sequence';
import { sequenceItemId } from '@/service/canvas/core/sequence/document';
import { NumField } from './sequence-fields';

export const effectNames = (isZh: boolean): Record<SequenceEffect['kind'], string> => isZh
  ? { motion: '推鏡', blur: '模糊', callout: '標示框', spotlight: '聚光燈' }
  : { motion: 'Motion', blur: 'Blur', callout: 'Callout', spotlight: 'Spotlight' };

// Stable ref so the selected card scrolls into view once, not on every render.
const reveal = (el: HTMLDivElement | null) => el?.scrollIntoView?.({ block: 'nearest' });

export function SequenceEffectsPanel({ seq, time, totalSec, isZh, selectedId, onSelect, onChange }: {
  selectedId?: string;
  onSelect: (id: string) => void;
  seq: CanvasSequence;
  time: number;
  totalSec: number;
  isZh: boolean;
  onChange: (seq: CanvasSequence) => void;
}) {
  const t = (zh: string, en: string) => isZh ? zh : en;
  const names = effectNames(isZh);
  const effects = seq.effects ?? [];
  const limit = Math.min(totalSec, SEQUENCE_LIMITS.maxTotalSec);
  const button = 'cursor-pointer rounded-[8px] border border-white/10 px-2 py-1.5 text-[11px] text-white/85 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40';
  const write = (items: SequenceEffect[]) => onChange({ ...seq, effects: items });
  function add(kind: SequenceEffect['kind']) {
    // At the end of the timeline, place a one-second effect on the final shot.
    const startSec = Math.max(0, time >= limit ? limit - 1 : Math.floor(time * 1000) / 1000);
    const id = sequenceItemId('fx');
    write([...effects, { id, kind, startSec, endSec: Math.min(limit, startSec + 1) }]);
    onSelect(id);
  }
  return (
    <section className="space-y-2 text-[11px] text-white/80">
      <div className="flex justify-between"><strong>{t('畫面效果', 'Visual effects')}</strong><span>{effects.length}/{SEQUENCE_LIMITS.effects}</span></div>
      <div className="grid grid-cols-2 gap-1">
        {(Object.keys(names) as SequenceEffect['kind'][]).map(kind => (
          <button type="button" className={button} key={kind} disabled={!(limit > 0) || effects.length >= SEQUENCE_LIMITS.effects} onClick={() => add(kind)}>+ {names[kind]}</button>
        ))}
      </div>
      {effects.map(effect => {
        const { id, kind, startSec, endSec } = effect;
        const update = (patch: Partial<SequenceEffect>) => write(effects.map(e => e.id === id ? { ...e, ...patch } : e));
        const percent = (field: 'xPct' | 'yPct' | 'widthPct' | 'heightPct' | 'zoomPct', label: string, fallback: number, min: number) => (
          <NumField label={`${label} %`} value={effect[field] ?? fallback} min={min} max={field === 'zoomPct' ? 200 : 100} step={1} onChange={v => update({ [field]: v })} />
        );
        return (
          <div key={id} onPointerDown={() => onSelect(id)} onFocus={() => onSelect(id)}
            ref={id === selectedId ? reveal : undefined}
            className={`space-y-1 rounded-lg border p-2 ${id === selectedId ? 'border-[#c6f24b]' : 'border-white/10'}`}>
            <div className="flex items-center justify-between">
              <span className={time >= startSec && time < endSec ? 'text-[#c6f24b]' : ''}>{names[kind]}</span>
              <button type="button" className={button} onClick={() => write(effects.filter(e => e.id !== id))}>{t('移除', 'Remove')}</button>
            </div>
            {endSec > limit && <p className="text-amber-300">{t('效果超出時間線', 'Effect exceeds timeline')}</p>}
            <div className="grid grid-cols-2 gap-2">
              <NumField label={t('開始 (秒)', 'Start (s)')} value={startSec} min={0} max={Math.max(0, Math.min(limit, endSec) - 0.001)} onChange={v => update({ startSec: v ?? 0 })} />
              <NumField label={t('結束 (秒)', 'End (s)')} value={endSec} min={startSec + 0.001} max={limit} onChange={v => { if (v !== undefined && v > startSec && v <= limit) update({ endSec: v }); }} />
              {percent('xPct', 'X', 50, 0)}{percent('yPct', 'Y', 50, 0)}
              {kind === 'motion' ? percent('zoomPct', t('放大', 'Zoom'), 130, 100) : <>
                {percent('widthPct', t('寬', 'Width'), 30, 1)}{percent('heightPct', t('高', 'Height'), 20, 1)}
              </>}
            </div>
          </div>
        );
      })}
    </section>
  );
}
