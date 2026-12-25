"use client";

// Right-click menu on a canvas node: add that node, or its whole group, to the agent chat.

import { variationCounts } from './workspace/video-variations';
import { useEffect } from "react";
import { CanvasGenerationMatches, type GenerationMenuContext } from './canvas-generation-matches';
import type { ContextMenuChoice } from "@/service/canvas-agent/context-block";

export function CanvasNodeMenu({
  x,
  y,
  isZh,
  choices,
  onPick,
  onClose,
  generation,
  onVariations,
}: {
  onVariations?: (count: number) => void;
  generation?: GenerationMenuContext;
  x: number;
  y: number;
  isZh: boolean;
  choices: readonly ContextMenuChoice[];
  onPick: (choice: ContextMenuChoice) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-canvas-node-menu]")) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [onClose]);

  const left = Math.max(8, Math.min(x, window.innerWidth - 228));
  const top = Math.max(8, Math.min(y, window.innerHeight - 240));

  return (
    <div
      data-canvas-node-menu
      role="menu"
      className="fixed z-50 w-52 overflow-hidden rounded-xl border border-white/10 bg-[#12161f]/95 p-1 shadow-2xl backdrop-blur-md"
      style={{ left, top, maxHeight: window.innerHeight - top - 8, overflowY: 'auto' }}
    >
      {choices.map((choice) => (
        <button
          key={choice.kind}
          type="button"
          role="menuitem"
          onClick={() => onPick(choice)}
          className="block w-full cursor-pointer rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-white/90 transition hover:bg-white/10"
        >
          {choice.kind === "node"
            ? isZh
              ? "加入聊天：這個節點"
              : "Add this node to chat"
            : isZh
              ? "加入聊天：整個群組"
              : "Add this group to chat"}
        </button>
      ))}
      {onVariations && <div className="border-t border-white/10 px-2.5 py-2 text-xs font-semibold text-white/90">
        {isZh ? '生成影片變體' : 'Generate variations'}
        <div className="mt-2 flex gap-1">
          {variationCounts.map(count => <button key={count} role="menuitem" type="button"
            aria-label={isZh ? `確認生成 ${count} 個付費變體前先預覽` : `Preview ${count} paid variations before confirming`}
            className="flex-1 cursor-pointer rounded-md bg-white/5 py-1.5 hover:bg-white/15"
            onClick={() => onVariations(count)}>{count}×</button>)}
        </div>
      </div>}
      {generation && <CanvasGenerationMatches key={generation.node?.id} {...generation} isZh={isZh} onClose={onClose} />}
    </div>
  );
}
