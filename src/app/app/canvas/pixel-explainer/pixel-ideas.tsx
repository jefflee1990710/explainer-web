'use client';

import { useState } from 'react';
import { Lightbulb, Loader2 } from 'lucide-react';
import type { PixelIdea } from '@/service/canvas/core/pixel-explainer/plan';

export function PixelIdeas({ isZh, disabled, suggest, onPick }: {
  isZh: boolean; disabled: boolean; suggest: () => Promise<PixelIdea[] | undefined>; onPick: (topic: string) => void;
}) {
  const [ideas, setIdeas] = useState<PixelIdea[]>([]);
  const [loading, setLoading] = useState(false);
  return <div className="nodrag nopan space-y-1.5 text-[11px]">
    <button type="button" disabled={disabled || loading} className="flex cursor-pointer items-center gap-1 text-white/60 hover:text-[#c6f24b] disabled:opacity-40"
      onClick={async () => { setLoading(true); setIdeas(await suggest() ?? []); setLoading(false); }}>
      {loading ? <Loader2 className="size-3 animate-spin" /> : <Lightbulb className="size-3" />}
      {loading ? (isZh ? '正在找題目…' : 'Finding topics…') : (isZh ? '推薦題目' : 'Suggest topics')}
    </button>
    {ideas.length > 0 && <ul className="nowheel max-h-56 space-y-1 overflow-y-auto">
      {ideas.map(idea => <li key={idea.title}>
        <button type="button" disabled={disabled} title={idea.turn} onClick={() => { onPick(`${idea.title}\n${idea.idea} ${idea.turn}`); setIdeas([]); }}
          className="w-full cursor-pointer rounded-lg border border-white/10 bg-white/5 p-2 text-left hover:border-[#c6f24b]/60">
          <span className="block font-semibold text-white/90">{idea.title}</span>
          <span className="mt-0.5 block leading-snug text-white/55">{idea.idea}</span>
        </button>
      </li>)}
    </ul>}
  </div>;
}
