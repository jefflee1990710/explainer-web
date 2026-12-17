"use client";

import { displayModelText } from '@/service/canvas/core/model-display';
import { useId, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { CanvasEdge, CanvasNode } from "@/model/canvas";
import { planAffectedRun } from "@/service/canvas/core/affected-run";
import { DialogBackdrop } from "@/presentation/components/dialog-backdrop";

type Props = {
  isZh: boolean;
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
  label?: string;
  disabled: boolean;
  onRun: (nodeIds: string[]) => Promise<void>;
};

// Confirmation captures the paid scope; the server rechecks it before starting.
export function CanvasUpdateAffected({ isZh, nodes, edges, disabled, onRun, label }: Props) {
  const titleId = useId();
  const [confirmedIds, setConfirmedIds] = useState<string[] | null>(null);
  const [submitting, setSubmitting] = useState(false);
  let plan: ReturnType<typeof planAffectedRun> = { nodeIds: [], rerunNodeIds: [], blockedNodeIds: [] };
  let error = "";
  try {
    plan = planAffectedRun(nodes, edges);
  } catch {
    error = isZh ? "畫布連線有循環，請先修正。" : "Fix the cycle in the canvas before running.";
  }
  const blocked = plan.blockedNodeIds.length > 0;
  const help = error || (blocked
    ? (isZh ? "請先等待執行中的上游完成，或完成 Director Replan。" : "Wait for busy upstream nodes or replan the Director first.")
    : plan.nodeIds.length === 0
      ? (isZh ? "所有節點已是最新版本" : "All nodes are up to date")
      : (isZh ? "依序更新過期或尚未完成的節點及其下游" : "Update outdated or unfinished nodes and their descendants in order"));

  const buttonLabel = label ?? (isZh ? "更新受影響節點" : "Update affected");

  return <>
    <button type="button" disabled={disabled || submitting || blocked || !!error || !plan.nodeIds.length}
      aria-label={label ? `${label} (${plan.nodeIds.length})` : isZh ? `更新受影響節點（${plan.nodeIds.length}）` : `Update affected nodes (${plan.nodeIds.length})`}
      title={help} onClick={() => setConfirmedIds([...plan.nodeIds])}
      className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] border border-amber-300/25 bg-amber-300/10 px-2.5 text-xs font-semibold text-amber-100 transition hover:bg-amber-300/20 disabled:cursor-not-allowed disabled:opacity-40">
      <RefreshCw className={`h-3.5 w-3.5 ${submitting ? "animate-spin" : ""}`} />
      <span className={label ? undefined : "hidden md:inline"}>{buttonLabel}</span>
      <span aria-label={isZh ? "受影響節點數" : "Affected node count"}>{plan.nodeIds.length}</span>
    </button>
    {confirmedIds !== null ? <DialogBackdrop className="grid place-items-center bg-black/70 p-6 backdrop-blur-sm"
      onClick={() => { if (!submitting) setConfirmedIds(null); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === "Escape" && !submitting) setConfirmedIds(null); }}
        className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#10141c] p-5 text-white shadow-2xl">
        <h2 id={titleId} className="text-sm font-semibold">{isZh ? "更新受影響節點" : "Update affected nodes"}</h2>
        <p className="mt-2 text-xs leading-relaxed text-white/65">{isZh
          ? `將依上游到下游順序執行 ${confirmedIds.length} 個節點，包含必要的上游與受影響的最終輸出。不會重跑未受影響的已完成分支。`
          : `Run ${confirmedIds.length} nodes in dependency order, including required upstream nodes and affected final outputs. Unaffected completed branches are kept.`}</p>
        <p className="mt-2 text-xs leading-relaxed text-amber-200">{isZh
          ? "會依各節點模型的實際用量扣除 credits；這不是免費操作。可用原有的停止按鈕停止後續執行。"
          : "Credits are charged for each model's actual usage. This is not a free operation. Use Stop to stop remaining work."}</p>
        <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto rounded-lg border border-white/10 bg-black/30 p-2 text-xs text-white/75">
          {confirmedIds.map((id) => { const node = nodes.find((item) => item.id === id); return <li key={id}>{displayModelText(node?.data.label || node?.data.modelId || id)}</li>; })}
        </ul>
        <div className="mt-5 flex justify-end gap-2">
          <button autoFocus type="button" disabled={submitting} onClick={() => setConfirmedIds(null)}
            className="cursor-pointer rounded-lg border border-white/15 bg-white/8 px-3 py-1.5 text-xs font-medium disabled:opacity-40">{isZh ? "取消" : "Cancel"}</button>
          <button type="button" disabled={disabled || submitting || blocked || !!error} onClick={async () => {
            setSubmitting(true);
            try { await onRun(confirmedIds); setConfirmedIds(null); }
            finally { setSubmitting(false); }
          }} className="cursor-pointer rounded-lg bg-[#c6f24b] px-3 py-1.5 text-xs font-bold text-black disabled:opacity-40">{isZh ? "確認並執行" : "Confirm and run"}</button>
        </div>
      </div>
    </DialogBackdrop> : null}
  </>;
}
