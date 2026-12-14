"use client";

import type { SequenceLayer } from '@/model/canvas-sequence';
import { coversFrame, kenBurns, overlayAt } from '@/service/canvas/core/sequence/variants';
import { NumField, SelectField, ToggleField } from './sequence-fields';

// Keep points relative to the layer so moving it also moves the animation.
export function SequenceKeyframes({ layer, time, totalSec, isZh, onPatch, onSeek }: {
  layer: SequenceLayer; time: number; totalSec: number; isZh: boolean;
  onPatch: (patch: Partial<SequenceLayer>) => void; onSeek: (time: number) => void;
}) {
  const points = layer.keyframes ?? [];
  const onChange = (keyframes: SequenceLayer['keyframes']) => onPatch({ keyframes });
  const sec = Math.round((time - layer.startSec) * 1000) / 1000;
  const duration = Math.min(600, Math.round((Math.min(layer.endSec ?? totalSec, totalSec) - layer.startSec) * 1000) / 1000);
  const canAdd = sec > 0 && sec <= duration && points.length < 16 && !points.some(p => p.sec === sec);
  const t = (zh: string, en: string) => isZh ? zh : en;
  const fields = [
    ['x','X %',-50,100], ['y','Y %',-50,100], ['scalePct',t('寬度 %','Width %'),5,150],
    ['opacity',t('不透明度','Opacity'),0,1], ['rotationDeg',t('旋轉 °','Rotation °'),-360,360],
  ] as const;
  return <div className="col-span-2 space-y-2 text-[11px] text-white/70">
    <div className="grid grid-cols-2 items-center gap-2">
      <NumField label={t('旋轉 °','Rotation °')} value={layer.rotationDeg ?? 0} min={-360} max={360} onChange={v => onPatch({ rotationDeg: v ?? 0 })} />
      <ToggleField label={t('裁切填滿','Cover crop')} value={coversFrame(layer)} onChange={cover => onPatch({ cover })} />
    </div>
    <p>Ken Burns · {t('取代起始值及關鍵影格','Replaces start values and keyframes')}</p>
    <div className="flex flex-wrap gap-1">
      {([['zoom-in','拉近','Zoom in'],['zoom-out','拉遠','Zoom out'],['pan-left','左移','Pan left'],['pan-right','右移','Pan right']] as const).map(([preset,zh,en]) =>
        <button key={preset} type="button" disabled={!(duration > 0)} className="rounded bg-white/10 px-2 py-1 disabled:opacity-40" onClick={() => onPatch(kenBurns(preset, duration))}>{t(zh,en)}</button>)}
    </div>
    <p>{t('上方為起始值。移動播放頭後新增關鍵影格。','The fields above set the start. Move the playhead to add keyframes.')}</p>
    <button type="button" disabled={!canAdd} className="rounded bg-white/10 px-2 py-1 text-[#c6f24b] disabled:opacity-40" onClick={() => onChange([...points, { sec, ...overlayAt(layer, time) }].sort((a,b) => a.sec - b.sec))}>
      {t('新增關鍵影格','Add keyframe')} · {sec}s
    </button>
    {points.map(point => <div key={point.sec} className="grid grid-cols-2 gap-1 rounded border border-white/10 p-2">
      <button type="button" className="text-left text-[#c6f24b]" onClick={() => onSeek(layer.startSec + point.sec)}>+{point.sec}s</button>
      <button type="button" className="text-right text-red-300" onClick={() => onChange(points.filter(p => p !== point))}>{t('移除','Remove')}</button>
      {fields.map(([key,label,min,max]) =>
        <NumField key={key} label={label} value={point[key] ?? layer.rotationDeg ?? 0} min={min} max={max} step={key === 'opacity' ? 0.05 : 1} onChange={value => onChange(points.map(p => p === point ? { ...p, [key]: value ?? Math.max(0,min) } : p))} />)}
      <SelectField label={t('進入緩動','Incoming easing')} value={point.easing ?? 'linear'} options={[
        { value: 'linear', label: t('線性','Linear') }, { value: 'ease-in', label: t('緩入','Ease in') },
        { value: 'ease-out', label: t('緩出','Ease out') }, { value: 'ease-in-out', label: t('緩入緩出','Ease in/out') },
      ]} onChange={easing => onChange(points.map(p => p === point ? { ...p, easing } : p))} />
    </div>)}
  </div>;
}
