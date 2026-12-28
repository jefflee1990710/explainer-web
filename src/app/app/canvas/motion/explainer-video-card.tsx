'use client';

import { useTransition } from 'react';
import { formatCanvasJobError } from '../format-canvas-job-error';
import { Loader2, Presentation, Trash2, Workflow } from 'lucide-react';
import { ComposedTextarea } from '../nodes/composed-text-field';
import { CopyNodeButton } from '../nodes/copy-node-button';
import type { ModelNodeCardView } from '../nodes/model-node-card-view';
import { NodeTitle } from '../nodes/node-title';
import { useCanvasNodeActions } from '../nodes/port-colors';

type Props = Pick<ModelNodeCardView, 'id' | 'data' | 'selected' | 'isZh' | 'isBusy' | 'isFlowRunning' |
  'onUpdateNodeData' | 'onDeleteNode' | 'updateToolParam'> & { onPlan: () => void | Promise<void> };

// These are workflow settings, not the resolution and duration of a single render.
const fields = [
  ['style', 'Style', '風格', 'motion', [
    ['motion', 'Motion graphics', '動態圖像'], ['diagram', 'Diagram', '圖解'], ['whiteboard', 'Whiteboard', '白板'],
    ['isometric', 'Isometric', '等角視圖'], ['product', 'Product demo', '產品示範'], ['data', 'Data', '數據圖表'],
  ]],
  ['duration', 'Duration', '片長', 30, [[15, '15s', '15 秒'], [30, '30s', '30 秒'], [45, '45s', '45 秒'], [60, '60s', '60 秒']]],
  ['aspectRatio', 'Aspect ratio', '畫面比例', '9:16', [['9:16'], ['16:9'], ['1:1']]],
  ['language', 'Language', '語言', 'en', [
    ['en', 'English', '英文'], ['yue', 'Cantonese', '廣東話'],
    ['zh-TW', 'Mandarin (Traditional)', '國語（繁體）'], ['zh-CN', 'Mandarin (Simplified)', '國語（簡體）'],
    ['ja', 'Japanese', '日文'], ['ko', 'Korean', '韓文'],
  ]],
  ['voice', 'Voice', '聲線', 'bella', [
    ['bella', 'Bella'], ['brian', 'Brian'], ['cathy', 'Cathy'], ['alan', 'Alan'], ['una', 'Una'], ['yu', 'Yu'],
  ]],
  ['captions', 'Captions', '字幕', 'active-word', [
    ['off', 'Off', '關閉'], ['clean', 'Clean', '簡潔'], ['bold', 'Bold', '粗體'], ['active-word', 'Highlight words', '逐字高亮'],
  ]],
] as const;

export function ExplainerVideoCard({ id, data, selected, isZh, isBusy, isFlowRunning, onUpdateNodeData,
  onDeleteNode, updateToolParam, onPlan }: Props) {
  const { readOnly } = useCanvasNodeActions();
  const params = data.toolParams ?? {};
  const speed = Number(params.speed ?? 1.2);
  // Local progress must not survive a reload, copy, or collaboration refresh.
  const [pending, startPlanning] = useTransition();
  const planning = pending || isBusy || params.planStatus === 'planning';
  const disabled = readOnly || planning || isFlowRunning;
  const error = params.planStatus === 'failed' && typeof params.planError === 'string' ? params.planError
    : data.lastError && formatCanvasJobError(data.modelId, data.lastError, isZh, data.lastJobId, data.lastCostUsd);
  const input = 'w-full rounded-lg border border-white/10 bg-[#0e121a] px-2 py-1.5 text-[11px] text-white/90 focus:border-[#c6f24b] focus:outline-none';

  return <div className={`w-[312px] space-y-3 rounded-[16px] border bg-[#12161f]/95 p-3.5 text-white shadow-xl ${selected ? 'border-[#c6f24b]' : 'border-white/10'}`}>
    <div className="flex items-center gap-2">
      <Presentation className="size-4 text-[#c6f24b]" />
      <NodeTitle label={data.label} subtitle={isZh ? '解說影片' : 'Explainer video'} disabled={disabled}
        onRename={label => onUpdateNodeData(id, { label })} />
      <CopyNodeButton />
      <button type="button" aria-label={isZh ? '移除' : 'Remove'} disabled={disabled} onClick={() => onDeleteNode(id)}
        className="nodrag cursor-pointer rounded-md p-1 text-white/50 hover:text-rose-300 disabled:opacity-40"><Trash2 className="size-3.5" /></button>
    </div>
    <fieldset disabled={disabled} className="nodrag nopan grid grid-cols-2 gap-2 text-[11px] text-white/65 disabled:opacity-60">
      <label className="col-span-2 grid gap-1">{isZh ? '主題' : 'Topic'}
        <ComposedTextarea rows={3} className={`${input} nowheel resize-none`} value={data.prompt ?? ''}
          placeholder={isZh ? '例如：為什麼天空是藍色的？' : 'For example: Why is the sky blue?'}
          onValue={prompt => onUpdateNodeData(id, { prompt })} />
      </label>
      {fields.map(([key, en, zh, fallback, options]) => (
        <label key={key} className="grid min-w-0 gap-1">{isZh ? zh : en}
          <select name={key} className={`${input} cursor-pointer`} value={String(params[key] ?? fallback)}
            onChange={event => updateToolParam(key, key === 'duration' ? Number(event.target.value) : event.target.value)}>
            {options.map(([value, english, chinese]) => <option key={value} value={value}>{(isZh && chinese) || english || value}</option>)}
          </select>
        </label>
      ))}
      <label className="col-span-2 flex items-center gap-2">{isZh ? '語速' : 'Speed'}
        <input name="speed" type="range" min={0.5} max={2} step={0.05} value={speed} className="flex-1 accent-[#c6f24b]"
          onChange={event => updateToolParam('speed', event.target.valueAsNumber)} />
        <span className="tabular-nums">{speed}×</span>
      </label>
    </fieldset>
    {error && !planning && <p role="alert" className="text-[11px] text-rose-300">{error}</p>}
    <button type="button" disabled={disabled || !data.prompt?.trim()} onClick={() => startPlanning(async () => { await onPlan(); })}
      className="nodrag nopan flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#c6f24b] py-2 text-xs font-semibold text-[#12161f] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45">
      {planning ? <Loader2 className="size-4 animate-spin" /> : <Workflow className="size-4" />}
      {planning ? (isZh ? '正在建立工作流程…' : 'Building workflow…') : (isZh ? '建立可編輯的工作流程' : 'Build editable workflow')}
    </button>
  </div>;
}
