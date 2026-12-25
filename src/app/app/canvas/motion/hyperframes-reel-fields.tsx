'use client';

import type { ModelNodeCardView } from '../nodes/model-node-card-view';

// Keep HyperFrames-only creative controls separate from the shared motion card.
export function HyperframesReelFields({toolParams, updateToolParam, isZh}: ModelNodeCardView) {
  const reel = toolParams.motionMode === 'reel';
  const field = 'nodrag nopan nowheel w-full rounded-[8px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90 focus:border-[#c6f24b]/60 focus:outline-none';
  return <>
    <label className="flex flex-col gap-1 text-[10.5px] text-white/65">{isZh ? '動畫模式' : 'Animation mode'}
      <select className={field} value={String(toolParams.motionMode ?? 'standard')} onChange={e=>updateToolParam('motionMode',e.target.value)}>
        <option value="standard">{isZh ? '標準' : 'Standard'}</option>
        <option value="reel">Motion Reel</option>
      </select>
    </label>
    {reel && <label className="flex flex-col gap-1 text-[10.5px] text-white/65">{isZh ? '節拍速度（BPM）' : 'Tempo (BPM)'}
      <input className={field} type="number" min={40} max={240} step={1} value={Number(toolParams.motionBpm ?? 120)}
        onChange={e=>updateToolParam('motionBpm',e.target.value === '' ? undefined : Number(e.target.value))} />
    </label>}
    {reel && <p className="col-span-full text-[10px] leading-relaxed text-white/50">{isZh
      ? '新生成動畫依節拍編排。無聲輸出，保留目前秒數及幀率。已有場景的修改保留原時間。'
      : 'New scenes follow the beat grid. Silent output keeps your duration and FPS. Existing scene edits preserve timing.'}</p>}
  </>;
}
