'use client';

import { useState } from 'react';
import type { CanvasModelCategory, CanvasModelSpec } from '@/model/canvas-model';
import { canvasModelDisplayName } from '@/service/canvas/catalog/model-names';
import { goals, recommendModels, sidebarCost, unavailable, type CostOrder, type Goal } from './model-recommendations';

const selectStyle = 'w-full min-w-0 rounded-md border border-white/10 bg-[#131823] px-1.5 py-1 text-white/90';
const goalKeys = Object.keys(goals) as Goal[];

export function costLabel(model: CanvasModelSpec, zh: boolean) {
  if (unavailable(model)) return zh ? '暫不可用' : 'Unavailable';
  const cost = sidebarCost(model);
  return cost === undefined ? (zh ? '估價未知' : 'Unknown cost') : `≈$${cost}`;
}

export function CanvasModelGuide({ models, category, locale, order, onOrder, onAdd }: {
  models: readonly CanvasModelSpec[];
  category: CanvasModelCategory | null;
  locale: string;
  order: CostOrder;
  onOrder: (order: CostOrder) => void;
  onAdd: (id: string) => void;
}) {
  const zh = locale.startsWith('zh');
  const [selected, setSelected] = useState<Goal>('image');
  const [preferences, setPreferences] = useState<Partial<Record<Goal, string>>>({});
  const options = goalKeys.filter(key => !category || goals[key][0] === category);
  const goal = options.includes(selected) ? selected : options[0];
  const preference = preferences[goal];
  const picks = recommendModels(models, goal, preference);
  const { auto, draft, quality } = picks;
  const name = (model: CanvasModelSpec) => canvasModelDisplayName(model, locale);
  const inputs = auto?.inputs.filter(port => new Set<string>(goals[goal][3]).has(port.id))
    .map(port => port.labels[zh ? 'zh-Hant' : 'en']).join(' + ');
  return (
    <div className="space-y-1.5 rounded-[10px] border border-white/10 bg-white/[.025] p-2 text-[11px] text-white/70">
      <select aria-label={zh ? '類別內排序' : 'Sort within categories'} className={selectStyle} value={order} onChange={e => onOrder(e.target.value as CostOrder)}>
        <option value="default">{zh ? '目錄順序' : 'Catalog order'}</option>
        <option value="asc">{zh ? '估價由低至高' : 'Cost · low to high'}</option>
        <option value="desc">{zh ? '估價由高至低' : 'Cost · high to low'}</option>
      </select>
      {order !== 'default' && <p>{zh ? '預設值估價，文字以輸入及輸出各 1,000 tokens 計。' : 'Default estimates. Text assumes 1,000 tokens in and 1,000 out.'}</p>}
      <details className="space-y-1.5">
        <summary className="cursor-pointer font-semibold text-[#c6f24b]">{zh ? '依目標自動選擇' : 'Auto Select by goal'}</summary>
        <select aria-label={zh ? '目標' : 'Goal'} className={selectStyle} value={goal} onChange={e => setSelected(e.target.value as Goal)}>
          {options.map(key => <option key={key} value={key}>{goals[key][zh ? 1 : 2]}</option>)}
        </select>
        {auto ? <>
          <select aria-label={zh ? '偏好模型' : 'Preferred model'} className={selectStyle} value={picks.candidates.some(m => m.id === preference) ? preference : ''} onChange={e => setPreferences({ ...preferences, [goal]: e.target.value })}>
            <option value="">{zh ? '無偏好，優先低估價' : 'No preference · lowest estimate'}</option>
            {picks.candidates.map(m => <option key={m.id} value={m.id}>{name(m)} · {costLabel(m, zh)}</option>)}
          </select>
          <p aria-live="polite">{inputs} → {name(auto)} · {costLabel(auto, zh)}</p>
          {preference && !picks.preferred && <p>{zh ? '偏好模型不相容或未就緒，改用其他模型。' : 'Preference incompatible or not ready. Using fallback.'}</p>}
          {picks.uncertain && <p>{zh ? '就緒狀態未確認，請刷新目錄。' : 'Readiness uncertain. Refresh catalog.'}</p>}
          <button type="button" className="w-full rounded-md bg-[#c6f24b] py-1 font-bold text-black" onClick={() => onAdd(auto.id)}>{zh ? '自動選擇並加入' : 'Auto Select & add'}</button>
          {([['draft', draft], ['quality', quality]] as const).map(([key, model]) => (
            <button key={key} type="button" className="block w-full rounded border border-white/10 px-1 py-1 text-left hover:border-[#c6f24b]" onClick={() => onAdd(model.id)}>
              + {key === 'draft' ? (zh ? '草稿' : 'Draft') : (zh ? '品質' : 'Quality')} · {name(model)} · {costLabel(model, zh)}
            </button>
          ))}
          <p>{zh ? '草稿優先低估價。品質依解析度、比例控制與輸入埠推估，未經評測。僅檢查目錄埠，實際相容性與費用依連線和設定而定。' : 'Draft favors cost. Quality uses resolution, aspect controls and ports, without benchmarks. Port match only. Wiring and settings affect compatibility and price.'}</p>
          {goal === 'text' && order === 'default' && <p>{zh ? '輸入及輸出各 1,000 tokens 估價。' : 'Estimate for 1,000 tokens in and 1,000 out.'}</p>}
        </> : <p>{zh ? '沒有可用且符合輸入需求的模型。請刷新目錄或更換目標。' : 'No available model matches these inputs. Refresh or change goal.'}</p>}
      </details>
    </div>
  );
}
