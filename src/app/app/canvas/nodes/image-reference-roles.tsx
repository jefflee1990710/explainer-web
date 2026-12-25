'use client';

import { imageRoles, validImageRoles } from '@/service/canvas/core/image-reference-roles';
import type { ModelNodeCardView } from './model-node-card-view';

export function ImageReferenceRoles({ id, nodes, edges, toolParams, updateToolParam, isZh, isBusy, isFlowRunning }: ModelNodeCardView) {
  const refs = edges.filter(edge => edge.target === id && edge.targetHandle === 'refImages');
  const saved = toolParams.imageReferenceRoles;
  const roles = validImageRoles(saved) ? saved : {};
  const stale = saved !== undefined && (!validImageRoles(saved) || Object.keys(roles).some(key => !refs.some(e => e.source === key)));
  if (!refs.length && !stale) return null;
  const labels = isZh ? ['背景鎖定', '角色', '物件', '風格'] : ['Background lock', 'Character', 'Object', 'Style'];
  return (
    // Fieldsets default to min-content width; allow long source labels to shrink inside the card.
    <fieldset disabled={isBusy || isFlowRunning} className="nodrag nowheel min-w-0 w-full max-h-44 space-y-1 overflow-x-hidden overflow-y-auto text-[11px]">
      <legend className="text-white/55">{isZh ? '參考圖用途' : 'Reference roles'}</legend>
      {refs.map(({ id: edgeId, source }, i) => {
        const data = nodes.find(n => n.id === source)?.data;
        return (
          <label key={edgeId} className="grid min-w-0 grid-cols-[minmax(0,1fr)_104px] items-center gap-2">
            <span className="min-w-0 truncate" title={data?.label || data?.fileName || data?.modelId || source}>{i + 1} · {data?.label || data?.fileName || data?.modelId || source}</span>
            <select className="min-w-0 w-full cursor-pointer rounded border border-white/10 bg-[#0b0e14] p-1" value={roles[source] ?? ''}
              onChange={event => {
                const role = imageRoles.find(item => item === event.target.value);
                // Selecting a new base image releases the previous background.
                const next = Object.fromEntries(Object.entries(roles).filter(([key, value]) =>
                  key !== source && !(role === 'background' && value === 'background')));
                if (role) next[source] = role;
                updateToolParam('imageReferenceRoles', next);
              }}>
              <option value="">{isZh ? '一般參考' : 'Reference'}</option>
              {imageRoles.map((role, index) => <option key={role} value={role}>{labels[index]}</option>)}
            </select>
          </label>
        );
      })}
      {stale && <button type="button" className="text-amber-300 underline" onClick={() => updateToolParam('imageReferenceRoles', {})}>
        {isZh ? '參考圖已失效，重設用途' : 'Invalid references · Reset roles'}
      </button>}
    </fieldset>
  );
}
