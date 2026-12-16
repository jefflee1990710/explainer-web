import { RotateCcw } from "lucide-react";
import type { CanvasAgentOp } from "@/model/canvas-agent";

const labels: Record<CanvasAgentOp["kind"], [string, string]> = {
  add_node: ["Nodes added", "新增節點"],
  update_node: ["Nodes updated", "更新節點"],
  move_node: ["Nodes moved", "移動節點"],
  remove_node: ["Nodes removed", "移除節點"],
  add_edge: ["Links added", "新增連線"],
  remove_edge: ["Links removed", "移除連線"],
  add_group: ["Groups added", "新增群組"],
  update_group: ["Groups updated", "更新群組"],
  remove_group: ["Groups removed", "移除群組"],
  mark_stale: ["Outputs marked stale", "標記過期輸出"],
};

export function CanvasAgentChangeSummary({ ops, isZh, onRollback }: {
  ops: readonly CanvasAgentOp[];
  isZh: boolean;
  onRollback?: () => void;
}) {
  // Count distinct targets per change type from history, independent of live previews.
  const targets = new Map<CanvasAgentOp["kind"], Set<string>>();
  for (const op of ops) {
    const ids = targets.get(op.kind) ?? new Set<string>();
    switch (op.kind) {
      case "add_node": ids.add(op.node.id); break;
      case "update_node": case "move_node": case "remove_node": ids.add(op.nodeId); break;
      case "add_edge": ids.add(op.edge.id); break;
      case "remove_edge": ids.add(op.edgeId); break;
      case "add_group": ids.add(op.group.id); break;
      case "update_group": case "remove_group": ids.add(op.groupId); break;
      case "mark_stale": op.nodeIds.forEach(id => ids.add(id)); break;
    }
    if (ids.size) targets.set(op.kind, ids);
  }
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong className="text-white/95">{isZh ? "已套用變更" : "Changes applied"}</strong>
      {onRollback && <button type="button" onClick={onRollback}
        className="inline-flex items-center gap-1 rounded-md border border-white/15 px-2 py-1 font-medium text-white/90 hover:bg-white/10">
        <RotateCcw className="size-3.5" />{isZh ? "回復變更" : "Rollback"}
      </button>}
    </div>
    <ul className="flex flex-wrap gap-1.5">
      {Array.from(targets, ([kind, ids]) => <li key={kind} className="rounded-md bg-white/[.06] px-2 tabular-nums">
        {labels[kind][isZh ? 1 : 0]} · {ids.size}
      </li>)}
    </ul>
  </>;
}
