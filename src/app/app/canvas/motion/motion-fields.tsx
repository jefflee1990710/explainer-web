'use client';

import { HyperframesReelFields } from './hyperframes-reel-fields';
import { MotionEditor } from '@/app/app/canvas/motion/motion-editor';
import { ComposedInput, ComposedTextarea } from '../nodes/composed-text-field';
import type { ModelNodeCardView } from '../nodes/model-node-card-view';

const animationStyles = { fade: '淡入', slide: '滑入', pop: '彈出', reveal: '逐步顯示' };
const kineticStyles = { bounce: '彈跳', typewriter: '打字機', ...animationStyles };
const chartStyles = { bar: '長條圖', line: '折線圖', pie: '圓餅圖', donut: '環形圖', progress: '進度條', counter: '數字計數' };
const stillStyles = { flat: '扁平', outline: '線稿', isometric: '等角視圖', minimal: '極簡' };
const field = 'nodrag nopan nowheel w-full min-w-0 rounded-[8px] border border-white/10 bg-[#12161f] px-2 py-1 text-[11px] text-white/90 focus:border-[#c6f24b]/60 focus:outline-none';
const label = 'flex min-w-0 flex-col gap-1 text-[10.5px] text-white/65';

export function MotionFields(view: ModelNodeCardView) {
  const { id, nodes, data, spec, toolParams: params, isZh, isBusy, isFlowRunning, onUpdateNodeData, updateToolParam } = view;
  const node = nodes.find(n => n.id === id);
  const video = spec.output.type === 'video';
  const chart = spec.id === 'scro:animated-chart';
  const kinetic = spec.id === 'scro:kinetic-text';
  const styles = Object.entries(chart ? chartStyles : !video ? stillStyles : kinetic ? kineticStyles : animationStyles);
  const style = String(params.motionStyle ?? '');
  const bg = String(params.motionBackground ?? '');
  const solid = /^#[\da-f]{6}$/i.test(bg);
  const patch = (change: Record<string, unknown>) => onUpdateNodeData(id, { toolParams: { ...params, ...change } });
  const hasScene = Boolean(data.motionArtwork?.scene || params.motionScene);

  return <fieldset disabled={isBusy || isFlowRunning} className="nodrag nopan grid min-w-0 grid-cols-2 gap-2 rounded-[10px] border border-white/8 bg-[#0b0e14]/80 p-2 disabled:opacity-60">
    {spec.id === 'scro:hyperframes' && <HyperframesReelFields {...view} />}
    {video && <>
      <label className={label}>{isZh ? '幀率' : 'Frame rate'}
        <select className={field} value={Number(params.motionFps ?? 30)} onChange={e => updateToolParam('motionFps', Number(e.target.value))}>
          {[24, 30, 60].map(n => <option key={n} value={n}>{n} fps</option>)}
        </select>
      </label>
      <label className="flex items-center gap-1.5 self-end py-1 text-[11px] text-white/80">
        <input type="checkbox" className="accent-[#c6f24b]" checked={params.motionLoop === true} onChange={e => updateToolParam('motionLoop', e.target.checked)} />
        {isZh ? '循環動畫' : 'Loop animation'}
      </label>
    </>}
    <label className={label}>{chart ? (isZh ? '圖表類型' : 'Chart type') : (isZh ? '風格' : 'Style')}
      <select className={field} value={style} onChange={e => updateToolParam('motionStyle', e.target.value || undefined)}>
        <option value="">{isZh ? '自動' : 'Auto'}</option>
        {style && !styles.some(([key]) => key === style) && <option value={style}>{style}</option>}
        {styles.map(([key, zh]) => <option key={key} value={key}>{isZh ? zh : key[0].toUpperCase() + key.slice(1)}</option>)}
      </select>
    </label>
    <div className={label}>
      <span>{isZh ? '背景' : 'Background'}</span>
      <div className="flex items-center gap-1">
        <select aria-label={isZh ? '背景' : 'Background'} className={field} value={solid ? 'solid' : bg}
          onChange={e => updateToolParam('motionBackground', e.target.value === 'solid' ? '#12161f' : e.target.value || undefined)}>
          <option value="">{isZh ? '自動' : 'Auto'}</option>
          <option value="transparent">{isZh ? '透明' : 'Transparent'}</option>
          <option value="solid">{isZh ? '純色' : 'Solid'}</option>
          {bg && !solid && bg !== 'transparent' && <option value={bg}>{bg}</option>}
        </select>
        {solid && <input type="color" aria-label={isZh ? '背景色' : 'Background color'} title={bg} className="h-6 w-7 shrink-0 cursor-pointer" value={bg} onChange={e => updateToolParam('motionBackground', e.target.value)} />}
      </div>
    </div>
    <label className={label}>{isZh ? '配色' : 'Colors'}
      <ComposedInput className={field} value={String(params.motionColors ?? '')} placeholder="#38bdf8, #fff" onValue={v => updateToolParam('motionColors', v)} />
    </label>
    <label className={label}>{isZh ? '字型' : 'Font'}
      <ComposedInput className={field} value={String(params.motionFont ?? '')} placeholder={isZh ? '自動' : 'Auto'} onValue={v => updateToolParam('motionFont', v)} />
    </label>
    {chart && <label className={`${label} col-span-full`}>{isZh ? '圖表資料' : 'Chart data'}
      <ComposedTextarea className={field} rows={3} value={String(params.motionData ?? '')} placeholder={'Q1, 24\nQ2, 56\nQ3, 72'} onValue={v => updateToolParam('motionData', v)} />
    </label>}
    {hasScene && <div className="col-span-full space-y-2 border-t border-white/10 pt-2">
      {node && <MotionEditor node={node} onChange={patch} isZh={isZh} />}
      {params.motionLocal === true && <p className="text-[11px] text-[#c6f24b]">{isZh ? '下次執行會使用手動編輯的場景。' : 'The next run uses your edited scene.'}</p>}
      <label className={label}>{isZh ? '使用 AI 編輯' : 'Edit with AI'}
        <ComposedTextarea rows={2} className={field} value={String(params.motionEdit ?? '')}
          placeholder={isZh ? '輸入修改指示，再按執行' : 'Describe changes, then run'}
          onValue={motionEdit => patch({ motionEdit, motionLocal: false,
            // Start each subsequent edit from the latest result, not an older manual draft.
            ...(!params.motionLocal && !params.motionEdit && data.motionArtwork && params.motionScene
              ? { motionScene: data.motionArtwork.scene } : {}),
          })} />
      </label>
    </div>}
  </fieldset>;
}
