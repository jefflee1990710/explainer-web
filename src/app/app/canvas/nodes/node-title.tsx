"use client";

import { useState } from "react";
import { Check, Pencil, X } from "lucide-react";
import { useCanvasNodeActions } from "./port-colors";

import { displayModelText } from '@/service/canvas/core/model-display';

// Keep the node identity visible even while its user label is being edited.
export function NodeTitle({ label, subtitle, disabled, onRename }: {
  label?: string;
  subtitle: string;
  disabled?: boolean;
  onRename: (label: string | undefined) => void;
}) {
  const { locale, readOnly } = useCanvasNodeActions();
  const isZh = locale.startsWith("zh");
  const [draft, setDraft] = useState<string | null>(null);
  const title = displayModelText(label?.trim() || "Unnamed");
  const rename = isZh ? "重新命名" : "Rename";
  function save() {
    if (draft !== null && !disabled && !readOnly) onRename(draft.trim() || undefined);
    setDraft(null);
  }

  return (
    <div className="group/title min-w-0 flex-1">
      {draft !== null && !readOnly ? (
        <div className="nodrag nopan flex items-center gap-1">
          <input
            autoFocus
            aria-label={rename}
            maxLength={40}
            disabled={disabled}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter") save();
              if (event.key === "Escape") setDraft(null);
            }}
            className="min-w-0 flex-1 rounded bg-white/10 px-1.5 py-0.5 text-[12px] font-semibold text-white outline-none focus:bg-white/15"
          />
          <button type="button" title={isZh ? "儲存" : "Save"} disabled={disabled} onClick={save} className="cursor-pointer rounded p-0.5 text-emerald-400 hover:bg-white/10">
            <Check className="h-3 w-3" />
          </button>
          <button type="button" title={isZh ? "取消" : "Cancel"} onClick={() => setDraft(null)} className="cursor-pointer rounded p-0.5 text-white/60 hover:bg-white/10">
            <X className="h-3 w-3" />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-1">
          <span title={title} className="truncate text-[12px] font-semibold text-white/90">{title}</span>
          {!readOnly && (
            <button type="button" disabled={disabled} title={rename} onClick={() => setDraft(displayModelText(label ?? ""))}
              className="nodrag nopan shrink-0 cursor-pointer rounded p-0.5 text-white/45 transition hover:bg-white/8 hover:text-white focus-visible:opacity-100 disabled:cursor-not-allowed disabled:opacity-40 [@media(hover:hover)]:opacity-0 group-hover/title:opacity-100">
              <Pencil className="h-3 w-3" />
            </button>
          )}
        </div>
      )}
      <div title={subtitle} className="truncate text-[10.5px] font-normal text-white/60">{subtitle}</div>
    </div>
  );
}
