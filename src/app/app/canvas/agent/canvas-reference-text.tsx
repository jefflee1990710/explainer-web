"use client";

import { CanvasAgentNodeLink } from "./canvas-agent-node-link";
import { Fragment, useMemo } from "react";
import type { CanvasGroup, CanvasNode } from "@/model/canvas";
import { contextChipLabel } from "@/service/canvas-agent/context-block";

// Display saved context as tags while preserving the original message sent to the assistant.
export function CanvasReferenceText({ text, nodes = [], groups = [], compactContext = false, names }: {
  text: string;
  nodes?: readonly CanvasNode[];
  groups?: readonly CanvasGroup[];
  compactContext?: boolean;
  names?: ReturnType<typeof agentNodeNames>;
}) {
  // Context metadata is sent to the assistant; only inline references appear in the bubble.
  const shown = compactContext ? visibleReferenceText(text) : text;
  const references = useMemo(() => names ?? agentNodeNames(nodes, false), [names, nodes]);
  const renderText = (value: string) => references ? value.split(references.pattern).map((part, i) => {
    const id = i % 2 ? references.byName.get(part) : null;
    return id ? <CanvasAgentNodeLink key={i} ids={[id]} title={id}>{part}</CanvasAgentNodeLink> : part;
  }) : value;
  const parts = [];
  let offset = 0;
  for (const match of shown.matchAll(/\[(node|group):([^\]\r\n]+)\]/g)) {
    const label = contextChipLabel({ kind: match[1] as "node" | "group", id: match[2] }, nodes, groups);
    const ids = match[1] === "node" ? nodes.filter(node => node.id === match[2]).map(node => node.id)
      : groups.find(group => group.id === match[2])?.memberIds ?? [];
    parts.push(<Fragment key={match.index}>{renderText(shown.slice(offset, match.index))}<CanvasAgentNodeLink ids={ids}><span title={match[0]} className="mx-0.5 inline rounded-md bg-[#12161f] px-1.5 py-0.5 text-[12px] font-semibold text-white ring-1 ring-inset ring-white/15">{label}</span></CanvasAgentNodeLink></Fragment>);
    offset = match.index + match[0].length;
  }
  return <>{parts}{renderText(shown.slice(offset))}</>;
}

// Link exact, unambiguous names only. Prefer the longest match for shared prefixes.
export function agentNodeNames(nodes: readonly CanvasNode[], includeLabels = true) {
  const byName = new Map<string, string | null>();
  if (includeLabels) {
    for (const node of nodes) {
      const name = node.data.label?.trim() || node.data.fileName?.trim();
      if (name) byName.set(name, byName.has(name) ? null : node.id);
    }
  }
  // IDs always identify the actual node, even if another node uses that ID as a label.
  for (const { id } of nodes) if (id) byName.set(id, id);
  const names = [...byName.keys()].filter(name => byName.get(name)).sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!names.length) return undefined;
  return { byName, pattern: new RegExp(`(?<![a-zA-Z0-9_-])(${names.join("|")})(?![a-zA-Z0-9_-])`, "gu") };
}

export function visibleReferenceText(text: string) {
  return text.replace(/^\[Context\]\r?\nThe user pointed at these\. Act on these ids\.\r?\n[\s\S]*?(?:\r?\n\r?\n|$)/, "");
}
