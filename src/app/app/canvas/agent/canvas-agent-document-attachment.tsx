"use client";

import { FileText, X } from "lucide-react";

// PDF attachments keep their filename visible without creating image preview URLs.
export function CanvasAgentDocumentAttachment({
  name,
  removeLabel,
  disabled,
  onRemove,
}: {
  name: string;
  removeLabel: string;
  disabled: boolean;
  onRemove: () => void;
}) {
  return (
    <span className="relative flex h-14 max-w-full items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 pr-6 text-white/80">
      <FileText className="h-5 w-5 shrink-0" />
      <span className="min-w-0 max-w-40 truncate text-[12px]" title={name}>{name}</span>
      <button
        type="button"
        aria-label={`${removeLabel}: ${name}`}
        title={removeLabel}
        disabled={disabled}
        onClick={onRemove}
        className="absolute -right-1 -top-1 flex h-4 w-4 cursor-pointer items-center justify-center rounded-full bg-[#11141b] text-white ring-1 ring-white/30 disabled:opacity-40"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}
