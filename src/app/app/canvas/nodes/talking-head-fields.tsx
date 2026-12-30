'use client';

import { templates } from '@/service/canvas/core/prompt-templates';

// Motion template is a dropdown only. The field below is the spoken transcript.
export function TalkingHeadFields({
  isZh, disabled, template, onTemplate,
}: {
  isZh: boolean;
  disabled: boolean;
  template: unknown;
  onTemplate: (key: string) => void;
}) {
  return (
    <label className="nodrag block text-xs text-white/75">
      {isZh ? '動作模板（選填）' : 'Motion template (optional)'}
      <select value={typeof template === 'string' ? template : ''} disabled={disabled}
        onChange={e => onTemplate(e.target.value)}
        className="mt-1 block min-h-11 w-full cursor-pointer rounded-lg border border-white/15 bg-[#0b0e14] px-2 text-white/90 focus-visible:outline-[#c6f24b] disabled:opacity-50">
        <option value="" disabled>{isZh ? '選擇模板…' : 'Choose a template…'}</option>
        {templates.avatar.map(group => <optgroup key={group.en} label={isZh ? group.zh : group.en}>
          {group.items.map(item => <option key={item.key} value={item.key}>{isZh ? item.zh : item.en}</option>)}
        </optgroup>)}
      </select>
    </label>
  );
}
