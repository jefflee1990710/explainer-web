"use client";

// Wired media removed from every track stays registered, so this is the way to put it back.
import { Plus } from "lucide-react";
import type { CanvasSequence } from "@/model/canvas-sequence";
import { appendSequenceSource } from "./sequence-instance-edits";
import type { SequenceSource } from "./use-sequence-sources";

export function SequenceSourcePanel({ seq, sources, isZh, onChange }: {
  seq: CanvasSequence;
  sources: Record<string, SequenceSource>;
  isZh: boolean;
  onChange: (next: CanvasSequence) => void;
}) {
  const used = new Set([...seq.tracks.video, ...seq.tracks.overlay, ...seq.tracks.audio].map((item) => item.ref));
  const unused = Object.entries(sources).filter(([ref]) => !used.has(ref));
  if (!unused.length) return null;
  return (
    <div className="mt-3 space-y-2">
      <h3 className="text-xs font-semibold text-white/80">{isZh ? "未使用的素材" : "Unused media"}</h3>
      {unused.map(([ref, source]) => (
        <button key={ref} type="button" onClick={() => onChange(appendSequenceSource(seq, ref, source.kind))}
          className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-white/10 p-2 text-left text-xs text-white/75 hover:bg-white/10"
          aria-label={`${isZh ? "加入來源" : "Add source"} ${source.label}`}>
          <span className="min-w-0 flex-1 truncate">{source.label}</span>
          <Plus className="h-3 w-3 shrink-0" />
        </button>
      ))}
    </div>
  );
}
