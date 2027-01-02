'use client';

import { PIXEL_SCENES, PIXEL_VOICES, type PixelSettings as Settings } from '@/service/canvas/core/pixel-explainer/plan';
import { field } from './pixel-view';

type Option = readonly [string | number, string, string?];
const LANGUAGES: Option[] = [['en', 'English', '英文'], ['yue', 'Cantonese', '廣東話'], ['zh-TW', 'Mandarin (Trad.)', '國語（繁體）'],
  ['zh-CN', 'Mandarin (Simp.)', '國語（簡體）'], ['ja', 'Japanese', '日文'], ['ko', 'Korean', '韓文']];

export function PixelSettings({ settings, isZh, disabled, onChange }: {
  settings: Settings; isZh: boolean; disabled: boolean; onChange: (patch: Partial<Settings>) => void;
}) {
  const t = (en: string, zh: string) => isZh ? zh : en;
  const fields: [keyof Settings, string, Option[]][] = [
    ['duration', t('Duration', '片長'), Object.keys(PIXEL_SCENES).map(s => [s, `${s}s`, `${s} 秒`])],
    ['aspectRatio', t('Aspect ratio', '畫面比例'), [['9:16', '9:16'], ['16:9', '16:9'], ['1:1', '1:1']]],
    ['language', t('Language', '語言'), LANGUAGES],
    ['voice', t('Voice', '聲線'), PIXEL_VOICES[settings.language].map(v => [v, v[0]!.toUpperCase() + v.slice(1)])],
    ['quality', t('Video quality', '影片畫質'), [['480p', '480p draft', '480p 草稿'], ['1080p', '1080p']]],
  ];
  return <fieldset disabled={disabled} className="nodrag nopan grid grid-cols-2 gap-2 text-[11px] text-white/65 disabled:opacity-60">
    {fields.map(([key, label, options]) => <label key={key} className="grid min-w-0 gap-1">{label}
      <select name={key} className={`${field} cursor-pointer`} value={String(settings[key])}
        onChange={e => onChange({ [key]: key === 'duration' ? Number(e.target.value) : e.target.value })}>
        {options.map(([value, en, zh]) => <option key={value} value={value}>{(isZh && zh) || en}</option>)}
      </select>
    </label>)}
    <div className="flex flex-col justify-end gap-1.5 pb-0.5">
      {([['captions', t('Captions', '字幕')], ['music', t('Music', '配樂')]] as const).map(([key, label]) =>
        <label key={key} className="flex cursor-pointer items-center gap-1.5">
          <input type="checkbox" name={key} checked={settings[key]} className="accent-[#c6f24b]" onChange={e => onChange({ [key]: e.target.checked })} />{label}
        </label>)}
    </div>
  </fieldset>;
}
