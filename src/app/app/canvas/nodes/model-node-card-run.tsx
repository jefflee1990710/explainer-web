import { nodeRestrictionIssues } from '@/service/canvas/core/model-restrictions';
import { Loader2, Play, RotateCcw } from "lucide-react";
import type { ModelNodeCardView } from "@/app/app/canvas/nodes/model-node-card-view";
import { CharacterOutfitPendingNotice } from "@/app/app/canvas/nodes/character-outfit-pending-notice";
import { characterOutfitPendingMessage } from "@/service/canvas/core/character-wardrobe";

import { ModelNodeWaitActions } from './model-node-wait-actions';

export function ModelNodeCardRun(view: ModelNodeCardView) {
  if (view.wait) return <ModelNodeWaitActions wait={view.wait} id={view.id} isZh={view.isZh} onResolveWait={view.onResolveWait} />;
  const { id, onRunNode, isZh, isBusy, missingRequiredLabels, pendingOutfits, canRun, isRerun } = view;
  const restrictions = nodeRestrictionIssues({ id, type: 'model', position: { x: 0, y: 0 }, data: view.data }, view.edges, view.spec, view.catalog);
  const outdatedInputs = view.upstreamState?.length ? view.upstreamState : undefined;
  const runnable = canRun && view.upstreamState !== null && !view.referenceUploading && !restrictions.length;
  const missingTitle =
    missingRequiredLabels.length > 0
      ? `${isZh ? "缺少必要輸入：" : "Missing required: "}${missingRequiredLabels.join(", ")}`
      : pendingOutfits.length > 0
        ? characterOutfitPendingMessage(pendingOutfits, isZh)
        : undefined;
  const waiting = view.status === "queued" && !view.data.lastJobId && view.edges.some(edge => edge.target === id);
  const runLabel = waiting || (!isBusy && view.upstreamState === null)
    ? isZh ? "等候上游完成…" : "Waiting for upstream…"
    : runnable && outdatedInputs
    ? isZh ? "上游已過期，仍要執行" : "Upstream Outdated, Run Anyway"
    : isBusy
    ? isZh
      ? "執行中…"
      : "Running…"
    : isRerun
      ? isZh
        ? "重新執行"
        : "Re-run"
      : isZh
        ? "執行"
        : "Run";

  return (
    <div className="flex flex-col gap-1.5">
      <CharacterOutfitPendingNotice pending={pendingOutfits} isZh={isZh} />
      {restrictions.length > 0 && <p role="alert" className="text-xs text-rose-300">{restrictions.join(' ')}</p>}
      <button
        type="button"
        disabled={!runnable}
        onClick={() => outdatedInputs ? onRunNode(id, outdatedInputs) : onRunNode(id)}
        title={missingTitle}
        className={`nodrag flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] px-3 py-2 text-center text-[12px] font-bold leading-tight transition ${
          !runnable
            ? "cursor-not-allowed bg-white/8 text-white/40"
            : outdatedInputs
              ? "inset-ring inset-ring-amber-400/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
            : isRerun
              ? "inset-ring inset-ring-sky-400/40 bg-sky-500/12 text-sky-200 hover:bg-sky-500/20"
              : "bg-[#c6f24b] text-[#11141b] shadow-[0_6px_18px_rgba(198,242,75,0.2)] hover:brightness-105"
        }`}
      >
        {isBusy ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
        ) : isRerun ? (
          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Play className="h-3.5 w-3.5 shrink-0 fill-current" />
        )}
        <span>{runLabel}</span>
      </button>
    </div>
  );
}
