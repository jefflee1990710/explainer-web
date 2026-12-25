'use client';

import { useId } from 'react';
import type { plazaEditorAction } from '@/presentation/actions/canvas-plaza';

type Choices = Awaited<ReturnType<typeof plazaEditorAction>>['choices'];

// Independent radio groups let an image serve as both cover and result.
export function CanvasPlazaMedia({ choices, coverId, resultId, isZh, onPick }: {
  choices: Choices;
  coverId: string;
  resultId: string;
  isZh: boolean;
  onPick: (field: 'coverId' | 'resultId', id: string) => void;
}) {
  const group = useId();
  const cover = isZh ? '封面' : 'Cover';
  const result = isZh ? '成果' : 'Result';
  const row = 'grid grid-cols-[minmax(0,1fr)_3rem_3rem] items-center gap-1';
  return <fieldset>
    <legend className="mb-1 text-white/70">{isZh ? '廣場優先展示成果，封面作為備用。可選同一張圖片。' : 'The Plaza previews the result first. The cover is a fallback and can be the same image.'}</legend>
    <div className={`${row} text-center text-white/60`}>
      <span className="text-left">{isZh ? '媒體節點' : 'Media node'}</span><span>{cover}</span><span>{result}</span>
    </div>
    <div className="max-h-60 divide-y divide-white/10 overflow-y-auto">
      {choices.map(item => <div key={item.id} className={`${row} py-2`}>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {item.kind === 'image' ? (
            // eslint-disable-next-line @next/next/no-img-element -- Canvas outputs may use arbitrary media hosts.
            <img src={item.url} alt="" loading="lazy" className="h-14 w-20 rounded-md bg-black object-contain" />
          ) : <video src={item.url} aria-label={item.label} controls playsInline preload="metadata" className="max-h-32 w-40 max-w-full rounded-md bg-black" />}
          <span className="min-w-0 break-all">{item.label}</span>
        </div>
        {(['coverId', 'resultId'] as const).map(field => {
          if (field === 'coverId' && item.kind !== 'image') return <span key={field} className="text-center text-white/40">—</span>;
          const isCover = field === 'coverId';
          return <label key={field} className="flex h-11 cursor-pointer items-center justify-center">
            <input type="radio" required name={`${group}-${field}`} aria-label={`${isCover ? cover : result} · ${item.label}`}
              checked={(isCover ? coverId : resultId) === item.id} onChange={() => onPick(field, item.id)} className="size-4 accent-[#c6f24b]" />
          </label>;
        })}
      </div>)}
    </div>
  </fieldset>;
}
