"use client";

import type { PromptInputReference } from "./prompt-input-references";

export function PromptReferenceList({ references, isZh, onInsert }: { references: readonly PromptInputReference[]; isZh: boolean; onInsert: (text: string) => void }) {
  if (!references.length) return null;
  return (
    <div className="mt-3">
      <div className="text-[10px] font-medium text-white/50">{isZh ? "輸入參考（點擊插入）" : "Input references (click to insert)"}</div>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {references.map((reference) => (
          <button key={reference.id} type="button" title={reference.name} onClick={() => onInsert(reference.text)} className="nodrag cursor-pointer rounded bg-[#c6f24b]/10 px-1.5 py-0.5 text-[11px] text-[#c6f24b]/90 transition hover:bg-[#c6f24b]/20">
            {reference.text} — {reference.name}
          </button>
        ))}
      </div>
    </div>
  );
}
