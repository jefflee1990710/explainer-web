"use client";

import type { CanvasAgentOp } from "@/model/canvas-agent";
import type { CanvasNode, CanvasGroup } from "@/model/canvas";
import { describeChange } from "@/service/canvas-agent/change-summary";
import { CanvasAgentChangeSummary } from "./canvas-agent-change-summary";
import { CanvasAgentNodeLink } from "./canvas-agent-node-link";
import { CanvasAgentResult } from "./canvas-agent-result";
import { useContext } from 'react';
import { CanvasAgentStatusContext } from './canvas-agent-status-context';
import { useAgentNavigation } from "./canvas-agent-navigation";

// Deleted objects have no live target. Keep their descriptions in the audit list.
export function affectedIds(op: CanvasAgentOp, groups: readonly CanvasGroup[]) {
  switch (op.kind) {
    case "add_node": return [op.node.id];
    case "update_node": case "move_node": return [op.nodeId];
    case "add_edge": return [op.edge.source, op.edge.target];
    case "mark_stale": return op.nodeIds;
    case "add_group": return op.group.memberIds;
    case "update_group": return groups.find(group => group.id === op.groupId)?.memberIds ?? [];
    default: return [];
  }
}

export function CanvasAgentChangeScope({ ops, isZh, nodes = [], groups = [], runAction, onRollback, onRerun }: {
  onRerun?: (id: string) => void;
  onRollback?: () => void;
  ops: CanvasAgentOp[]; isZh: boolean; nodes?: readonly CanvasNode[]; groups?: readonly CanvasGroup[]; runAction?: React.ReactNode;
}) {
  const nav = useAgentNavigation();
  const statuses = useContext(CanvasAgentStatusContext);
  const live = new Map(nodes.map(node => [node.id, node]));
  const changes = ops.map(op => ({ text: describeChange(op, isZh), ids: affectedIds(op, groups).filter(id => live.has(id)) }));
  const ids = [...new Set(changes.flatMap(change => change.ids))];
  const affected = ids.map(id => live.get(id)!);
  return <section className="w-full min-w-0 space-y-2 rounded-xl border border-white/10 bg-white/[.035] p-3 text-xs leading-5 text-white/80">
    <CanvasAgentChangeSummary ops={ops} isZh={isZh} onRollback={onRollback} />
    {nav && ids.length > 0 && <CanvasAgentNodeLink ids={ids}>{isZh ? "顯示所有受影響節點" : "Show all affected"}</CanvasAgentNodeLink>}
    {affected.length > 0 && <ul className="max-h-96 divide-y divide-white/10 overflow-y-auto">{affected.map(node => <CanvasAgentResult key={node.id} node={node} isZh={isZh} onRerun={onRerun} />)}</ul>}
    <details><summary className="cursor-pointer text-white/65">{isZh ? "變更明細" : "Change details"}</summary>
      <ul className="mt-2 max-h-52 space-y-1 overflow-y-auto break-all">
        {changes.map(({ text, ids }, i) => <li key={i}><CanvasAgentNodeLink ids={ids}>{text}</CanvasAgentNodeLink></li>)}
      </ul>
    </details>
    {runAction && <div className="space-y-2 [&>div]:ml-0">
      {affected.some(node => (statuses?.get(node.id) ?? node.data.status) === 'failed') && <p className="text-amber-200">{isZh ? "重試前請確認執行範圍。" : "Review the run scope before retrying."}</p>}
      {runAction}
    </div>}
  </section>;
}
