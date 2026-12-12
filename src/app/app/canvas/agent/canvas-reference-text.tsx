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
  const shown = compactContext ? text.replace(/^\[Context\]\r?\nThe user pointed at these\. Act on these ids\.\r?\n([\s\S]*?)(?:\r?\n\r?\n|$)/, (_block, lines: string) => {
    const refs = [...lines.matchAll(/^- (node|group) ([^\s]+).*$/gm)].map((match) => `[${match[1]}:${match[2]}]`);
    return refs.length ? `${refs.join(" ")}\n\n` : _block;
  }) : text;
  const parts = [];
  let offset = 0;
  for (const match of shown.matchAll(/\[(node|group):([^\]\r\n]+)\]/g)) {
    const label = contextChipLabel({ kind: match[1] as "node" | "group", id: match[2] }, nodes, groups);
    parts.push(<Fragment key={match.index}>{shown.slice(offset, match.index)}<span title={match[0]} className={`mx-0.5 inline rounded-md px-1.5 py-0.5 text-[12px] font-semibold ring-1 ring-inset ${compactContext ? "bg-cyan-950/15 text-cyan-950 ring-cyan-950/25" : "bg-cyan-400/20 text-cyan-100 ring-cyan-300/25"}`}>{label}</span></Fragment>);
    offset = match.index + match[0].length;
  }
  return <>{parts}{shown.slice(offset)}</>;
}
