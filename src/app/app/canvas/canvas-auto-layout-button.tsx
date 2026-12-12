"use client";

import { Network } from "lucide-react";

// Match the neighboring fit-view control in the bottom-right canvas toolbar.
export function CanvasAutoLayoutButton({ isZh, disabled, onLayout }: {
  isZh: boolean;
  disabled: boolean;
  onLayout: () => void;
}) {
  const label = isZh ? "自動排版" : "Auto layout";
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onLayout}
      className="grid h-8 w-8 cursor-pointer place-items-center rounded-[10px] border border-white/10 bg-[#12161f]/90 text-white/75 shadow-lg backdrop-blur-md transition hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
    >
      <Network className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
}
