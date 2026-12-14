'use client';

import { PanelsTopLeft } from 'lucide-react';
import { useNodePreference, type NodePreference } from './node-display';

export function NodeDisplaySelect({ isZh }: { isZh: boolean }) {
  const mode = useNodePreference(state => state.mode);
  const current = mode;
  const labels = isZh
    ? { auto: '自動', compact: '精簡', standard: '標準', expanded: '展開' }
    : { auto: 'Auto', compact: 'Compact', standard: 'Standard', expanded: 'Expanded' };
  const title = `${isZh ? '節點顯示' : 'Node display'} · ${labels[current]}`;
  return (
    <label title={title} className="relative flex h-8 shrink-0 items-center rounded-[10px] border border-white/15 bg-white/4 text-xs font-semibold text-white/85 hover:border-[#c6f24b]/40 focus-within:border-[#c6f24b]">
      <PanelsTopLeft aria-hidden className="pointer-events-none absolute left-2 size-4" />
      <select aria-label={title} value={mode}
        onChange={event => useNodePreference.setState({ mode: event.target.value as NodePreference })}
        className="h-full w-8 cursor-pointer appearance-none bg-transparent text-transparent outline-none lg:w-auto lg:appearance-auto lg:pl-8 lg:text-white/85">
        {Object.entries(labels).map(([value, label]) => <option className="bg-[#12161f] text-white" key={value} value={value}>{label}</option>)}
      </select>
    </label>
  );
}
