import { useState } from 'react';
import { combinePrompt, templates, type TemplateKind } from '@/service/canvas/core/prompt-templates';

export function PromptTemplatePicker({ kind, isZh, disabled, text, preset, wired, onApply }: {
  kind: TemplateKind;
  isZh: boolean;
  disabled: boolean;
  text: string;
  preset: unknown;
  wired: boolean;
  onApply: (prompt: string, key: string) => void;
}) {
  const groups = templates[kind];
  const presets = groups.flatMap(group => group.items);
  const [append, setAppend] = useState(kind !== 'avatar');
  const current = wired ? undefined : presets.find(p => p.key === preset);
  const edited = current && current.prompt !== text;
  function apply(key: string, restore = false) {
    const next = presets.find(p => p.key === key);
    if (!next || disabled) return;
    const mode = append && !restore ? 'append' : 'replace';
    const warning = wired
      ? (isZh ? '套用後，此節點不再跟隨上游提示詞。繼續嗎？' : 'Override the connected prompt on this node with the template?')
      : (isZh ? '要用模板取代目前的提示詞嗎？' : 'Replace your current prompt with the template?');
    if ((wired || (mode === 'replace' && text && text !== current?.prompt && text !== next.prompt)) && !window.confirm(warning)) return;
    onApply(combinePrompt(text, next.prompt, mode), key);
  }
  return (
    <div className="nodrag space-y-1 text-xs">
      <label className="block text-white/75">
        {kind === 'avatar' ? (isZh ? '動作模板（選填）' : 'Motion template (optional)') : (isZh ? '提示詞模板（選填）' : 'Prompt template (optional)')}
        <select value={current?.key ?? ''} disabled={disabled} onChange={e => apply(e.target.value)}
          className="mt-1 block min-h-11 w-full cursor-pointer rounded-lg border border-white/15 bg-[#0b0e14] px-2 text-white/90 focus-visible:outline-[#c6f24b] disabled:opacity-50">
          <option value="" disabled>{isZh ? '選擇模板…' : 'Choose a template…'}</option>
          {groups.map(group => <optgroup key={group.en} label={isZh ? group.zh : group.en}>
            {group.items.map(p => <option key={p.key} value={p.key}>{isZh ? p.zh : p.en}</option>)}
          </optgroup>)}
        </select>
      </label>
      {text && <label className="flex min-h-8 cursor-pointer items-center gap-2 text-white/80">
        <input type="checkbox" checked={append} disabled={disabled} onChange={e => setAppend(e.target.checked)} />
        {isZh ? '將新模板追加至現有內容' : 'Append next template to prompt'}
      </label>}
      {current && <div className="flex items-center justify-between gap-2 text-[#c6f24b]">
        <span role="status">{edited ? (isZh ? '已修改' : 'Edited') : (isZh ? '已套用 · 可直接修改' : 'Applied · Edit below')}</span>
        {edited && <button type="button" disabled={disabled} onClick={() => apply(current.key, true)}
          className="cursor-pointer py-2 underline underline-offset-2 disabled:opacity-50">
          {isZh ? '還原模板原文' : 'Restore template'}
        </button>}
      </div>}
    </div>
  );
}
