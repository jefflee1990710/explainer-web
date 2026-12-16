"use client";

// Intro text and starter prompts shown before the first message.

import type { CanvasNode } from "@/model/canvas";
import type { CanvasAgentCopy } from "@/app/app/canvas/agent/canvas-agent-copy";

export function CanvasAgentEmpty({
  copy,
  nodes,
  selectedIds,
  disabled,
  onPick,
}: {
  copy: CanvasAgentCopy;
  nodes: readonly CanvasNode[];
  selectedIds: readonly string[];
  disabled?: boolean;
  onPick: (text: string) => void;
}) {
  // Ignore stale selections and target a lone asset even before it is selected.
  const selected = new Set(selectedIds);
  const targets = nodes.length === 1 ? nodes : nodes.filter((node) => selected.has(node.id));
  const data = targets[0]?.data;
  const kind = data?.mediaKind ?? data?.outputKind;
  const suggestions = !nodes.length
    ? copy.suggestions
    : targets.length > 1
      ? copy.starters.multiple
      : kind === "image" || kind === "video"
        ? copy.starters[kind]
        : copy.starters.canvas;
  const references = targets.map((node) => `[node:${node.id}]`).join(" ");
  return (
    <div className="flex flex-col gap-2.5 py-1">
      <p className="text-xs leading-5 text-white/55">{copy.subtitle}</p>
      <div className="flex flex-wrap gap-1.5">
        {suggestions.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            disabled={disabled}
            onClick={() => onPick(references ? `${references} ${suggestion}` : suggestion)}
            className="cursor-pointer rounded-full border border-white/12 bg-white/5 px-3 py-1.5 text-[11px] text-white/80 transition hover:border-[#c6f24b]/50 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {suggestion}
          </button>
        ))}
      </div>
    </div>
  );
}
