import { OPENROUTER_ACCOUNT_VIDEO_MODELS } from '@/service/openrouter/account-media-models';

export function supportsAvatarTemplates(model?: string) {
  return !!model?.startsWith('heygen/') && OPENROUTER_ACCOUNT_VIDEO_MODELS.some(m => m.id === model && m.avatar);
}

const presets = [
  { key: 'still', zh: '定鏡講解', en: 'Static Presenter',
    prompt: 'Stay in place and face the camera. Keep a steady medium shot. Blink naturally and nod gently to emphasize key points.' },
  { key: 'walk', zh: '邊行邊講', en: 'Walk & Talk',
    prompt: 'Walk slowly toward the camera while speaking. Keep eye contact and use small, natural hand gestures. The camera tracks backward smoothly.' },
  { key: 'turn', zh: '轉換 2–3 個角度', en: 'Multi-Angle',
    prompt: 'Start facing forward. Turn slightly to the left, return to center, then turn slightly to the right. Pause briefly at each angle while speaking.' },
];

export function HeyGenPromptTemplate({ isZh, disabled, text, preset, wired, onApply }: {
  isZh: boolean;
  disabled: boolean;
  text: string;
  preset: unknown;
  wired: boolean;
  onApply: (prompt: string, key: string) => void;
}) {
  const current = wired ? undefined : presets.find(p => p.key === preset);
  const edited = current && current.prompt !== text;
  function apply(key: string) {
    const next = presets.find(p => p.key === key);
    if (!next || disabled) return;
    const warning = wired
      ? (isZh ? '套用後，此節點將改用模板，不再跟隨上游提示詞。繼續嗎？' : 'Override the connected prompt on this node with the template?')
      : (isZh ? '要用模板取代目前的提示詞嗎？' : 'Replace your current prompt with the template?');
    if ((wired || (text && text !== current?.prompt && text !== next.prompt)) && !window.confirm(warning)) return;
    onApply(next.prompt, key);
  }
  return (
    <div className="nodrag space-y-1 text-xs">
      <label className="block text-white/75">
        {isZh ? '動作模板（選填）' : 'Motion template (optional)'}
        <select value={current?.key ?? ''} disabled={disabled} onChange={e => apply(e.target.value)}
          className="mt-1 block min-h-11 w-full cursor-pointer rounded-lg border border-white/15 bg-[#0b0e14] px-2 text-white/90 focus-visible:outline-[#c6f24b] disabled:opacity-50">
          <option value="" disabled>{isZh ? '選擇模板…' : 'Choose a template…'}</option>
          {presets.map(p => <option key={p.key} value={p.key}>{isZh ? p.zh : p.en}</option>)}
        </select>
      </label>
      {current && <div className="flex items-center justify-between gap-2 text-[#c6f24b]">
        <span role="status">{edited ? (isZh ? '已修改' : 'Edited') : (isZh ? '已套用 · 可直接修改' : 'Applied · Edit below')}</span>
        {edited && <button type="button" disabled={disabled} onClick={() => apply(current.key)}
          className="cursor-pointer py-2 underline underline-offset-2 disabled:opacity-50">
          {isZh ? '還原模板原文' : 'Restore template'}
        </button>}
      </div>}
    </div>
  );
}
