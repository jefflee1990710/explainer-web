"use client";

import { useEffect, useState } from "react";
import type { SmartChoice } from "./workspace/smart-connection";

// Keep the release point fixed while the user filters models or port roles.
export function CanvasConnectionPicker({
  x,
  y,
  downstream,
  choices,
  isZh,
  onPick,
  onClose,
}: {
  x: number;
  y: number;
  downstream: boolean;
  choices: SmartChoice[];
  isZh: boolean;
  onPick: (key: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  useEffect(() => {
    const dismiss = (e: PointerEvent) => {
      if (!(e.target instanceof Element && e.target.closest("[data-connection-picker]"))) onClose();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", escape);
    };
  }, [onClose]);
  const visible = choices.filter((c) =>
    `${c.title} ${c.detail}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const heading = downstream
    ? isZh
      ? "接下來要做什麼？"
      : "What’s next?"
    : isZh
      ? "新增輸入來源"
      : "Add an input";
  return (
    <div
      data-connection-picker
      role="dialog"
      aria-label={heading}
      className="fixed z-50 flex max-h-[min(26rem,calc(100dvh-16px))] w-[min(22rem,calc(100vw-16px))] flex-col rounded-xl border border-white/10 bg-[#12161f]/95 p-2 text-xs text-white shadow-2xl backdrop-blur-md"
      style={{
        left: `clamp(8px, ${x}px, 100vw - 22rem - 8px)`,
        top: `clamp(8px, ${y}px, 100dvh - 26rem - 8px)`,
      }}
    >
      <header className="flex items-center justify-between px-2 py-1 font-bold">
        {heading}
        <button
          type="button"
          className="cursor-pointer p-1"
          aria-label={isZh ? "關閉" : "Close"}
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <input
        autoFocus
        type="search"
        aria-label={isZh ? "搜尋動作" : "Search actions"}
        placeholder={isZh ? "搜尋動作或模型" : "Search actions or models"}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="mb-1 rounded-lg border border-white/10 bg-black/25 p-2 outline-none focus:border-[#c6f24b]/70"
      />
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        {visible.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => onPick(c.key)}
            className="block w-full cursor-pointer rounded-lg p-2 text-left hover:bg-white/10 focus-visible:bg-white/10"
          >
            <span className="flex flex-wrap items-center justify-between gap-1 font-semibold">
              {c.title}
              <span className="text-[11px] font-normal text-white/70">{c.price}</span>
            </span>
            <span className="text-[11px] text-white/55">
              {c.recommended && <span className="mr-2 text-[#c6f24b]">{isZh ? "推薦" : "Recommended"}</span>}
              {c.detail}
            </span>
          </button>
        ))}
        {!visible.length && (
          <p className="p-3 text-white/60">{isZh ? "沒有相容的動作" : "No matching actions"}</p>
        )}
      </div>
    </div>
  );
}
