"use client";

import { ArrowRight } from 'lucide-react';
import { useEffect } from 'react';

// Keep the assistant interactive; the shade never intercepts a first click.
export function CanvasAgentGuide({ isZh, dismiss }: { isZh: boolean; dismiss: () => void }) {
  useEffect(() => {
    const close = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('[data-agent-guide]')) return;
      dismiss();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('focusin', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('focusin', close);
      document.removeEventListener('keydown', key);
    };
  }, [dismiss]);

  return (
    <div className="pointer-events-none relative z-40 hidden w-0 shrink-0 lg:block">
      <div className="absolute inset-y-0 right-0 flex w-screen items-center justify-end bg-black/65 pr-5">
        <aside data-agent-guide className="pointer-events-auto w-72 rounded-2xl border border-[#c6f24b]/40 bg-[#151b26] p-5 shadow-xl">
          <h2 className="flex items-center justify-between text-sm font-semibold text-[#c6f24b]">
            {isZh ? '從右邊的 AI 助手開始' : 'Start with the AI assistant'} <ArrowRight size={18} aria-hidden />
          </h2>
          <p className="my-3 text-sm leading-6 text-slate-200">{isZh ? '點選一張範例圖卡直接開始，或在右下方輸入你的想法。助手會幫你在畫布上建立工作流程。' : 'Pick a card to start right away, or type your idea at the bottom right. The assistant will build a workflow on your canvas.'}</p>
          <button type="button" onClick={dismiss} className="cursor-pointer rounded-lg bg-[#c6f24b] px-3 py-2 text-xs font-semibold text-black">{isZh ? '知道了' : 'Got it'}</button>
        </aside>
      </div>
    </div>
  );
}
