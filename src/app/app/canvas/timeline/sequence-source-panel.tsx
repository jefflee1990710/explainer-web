"use client";

// Connected media can be inserted repeatedly without adding or deleting graph wires.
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
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold text-white/80">{isZh ? "來源" : "Sources"}</h3>
      {Object.entries(sources).map(([ref, source]) => (
        <button key={ref} type="button" onClick={() => onChange(appendSequenceSource(seq, ref, source.kind))}
          className="flex w-full cursor-pointer items-center gap-2 rounded-lg border border-white/10 p-2 text-left text-xs text-white/75 hover:bg-white/10"
          aria-label={`${isZh ? "加入來源" : "Add source"} ${source.label}`}>
          <span className="min-w-0 flex-1 truncate">{source.label}</span>
          <Plus className="h-3 w-3 shrink-0" />
        </button>
      ))}
      {!Object.keys(sources).length && <p className="text-xs text-white/40">{isZh ? "連接影片、圖片或音訊以加入來源" : "Connect video, image or audio sources"}</p>}
    </div>
  );
}
