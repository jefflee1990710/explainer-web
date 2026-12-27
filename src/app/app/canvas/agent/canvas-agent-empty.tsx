"use client";

// Intro text and starter prompts shown before the first message.

import Image from 'next/image';
import { ArrowUpRight } from 'lucide-react';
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
    <div className="mx-auto flex max-w-lg flex-col gap-4 py-4">
      <div className="space-y-1">
        <p className="text-sm font-semibold text-[#c6f24b]">{copy.freeChat}</p>
        <p className="text-[13px] leading-5 text-slate-300">{copy.subtitle}</p>
      </div>
      {!nodes.length && <p className="text-xs text-slate-400">{copy.start}</p>}
      <div className="grid gap-2">
        {suggestions.map((suggestion, index) => (
          <button
            key={suggestion}
            type="button"
            disabled={disabled}
            onClick={() => {
              void import('@/presentation/components/analytics/track').then(({ track }) => {
                track('assistant_starter_clicked', { index, blank: !nodes.length });
              }).catch(() => undefined);
              onPick(references ? `${references} ${suggestion}` : suggestion);
            }}
            className="group flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#161d29] px-3 py-2.5 text-left text-xs leading-5 text-slate-200 hover:border-[#c6f24b]/50 hover:bg-[#1b2432] focus-visible:ring-2 focus-visible:ring-[#c6f24b] disabled:cursor-not-allowed disabled:opacity-50 motion-safe:transition-colors"
          >
            {!nodes.length && (
              <Image unoptimized src={`/agent-starter-${index}.webp`} alt="" width={96} height={72}
                className="w-[25%] max-w-28 shrink-0 rounded-lg" />
            )}
            <span className="flex-1">{suggestion}</span>
            <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-slate-400 group-hover:text-[#c6f24b]" />
          </button>
        ))}
      </div>
    </div>
  );
}
