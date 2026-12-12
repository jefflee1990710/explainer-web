import { Fragment } from "react";
import type { CanvasGroup, CanvasNode } from "@/model/canvas";
import { contextChipLabel } from "@/service/canvas-agent/context-block";

// Display saved context as tags while preserving the original message sent to the assistant.
export function CanvasReferenceText({ text, nodes = [], groups = [], compactContext = false }: {
  text: string;
  nodes?: readonly CanvasNode[];
  groups?: readonly CanvasGroup[];
  compactContext?: boolean;
}) {
  // Context metadata is sent to the assistant; only inline references appear in the bubble.
  const shown = compactContext ? text.replace(/^\[Context\]\r?\nThe user pointed at these\. Act on these ids\.\r?\n[\s\S]*?(?:\r?\n\r?\n|$)/, "") : text;
  const parts = [];
  let offset = 0;
  for (const match of shown.matchAll(/\[(node|group):([^\]\r\n]+)\]/g)) {
    const label = contextChipLabel({ kind: match[1] as "node" | "group", id: match[2] }, nodes, groups);
    parts.push(<Fragment key={match.index}>{shown.slice(offset, match.index)}<span title={match[0]} className="mx-0.5 inline rounded-md bg-[#12161f] px-1.5 py-0.5 text-[12px] font-semibold text-white ring-1 ring-inset ring-white/15">{label}</span></Fragment>);
    offset = match.index + match[0].length;
  }
  return <>{parts}{shown.slice(offset)}</>;
}
