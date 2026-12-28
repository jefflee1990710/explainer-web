'use client';

import { useState } from 'react';
import { ModelNodeRecovery } from './model-node-recovery';
import { DEPTH_REFRAME_MODEL_ID } from '@/service/canvas/core/depth-reframe';
import { nodeRestrictionIssues } from '@/service/canvas/core/model-restrictions';
import { isMotionTool } from '../motion/motion-options';
import { Loader2, Play, RotateCcw } from "lucide-react";
import type { ModelNodeCardView } from "@/app/app/canvas/nodes/model-node-card-view";
import { CharacterOutfitPendingNotice } from "@/app/app/canvas/nodes/character-outfit-pending-notice";
import { characterOutfitPendingMessage } from "@/service/canvas/core/character-wardrobe";

import { ModelNodeRunMenu } from './model-node-run-menu';
import { ModelNodeWaitActions } from './model-node-wait-actions';
import { isOutputStale } from '@/service/canvas/core/stale-outputs';
import { GPU_FEATURES_CLOSED_ERROR, isGpuCanvasModelId } from '@/service/comfy/gpu-features';

export function ModelNodeCardRun(view: ModelNodeCardView) {
  const [blocked, setBlocked] = useState(false);
  // A missing or running sibling can hide usable previews from upstreamState.
  const incoming = view.upstreamState === null && new Set(view.edges.filter(edge => edge.target === view.id).map(edge => edge.source));
  const outdatedCount = incoming
    ? view.nodes?.filter(node => incoming.has(node.id) && isOutputStale(node.data) && node.data.status === 'completed').length
    : view.upstreamState?.length;
  const notice = outdatedCount ? <p role="status" className="text-xs text-amber-300">
    {view.isZh ? `有 ${outdatedCount} 個上游輸出已過期。` : `Outdated upstream outputs: ${outdatedCount}.`}
  </p> : null;
  if (view.wait) return <>{notice}<ModelNodeWaitActions wait={view.wait} id={view.id} isZh={view.isZh} onResolveWait={view.onResolveWait} /></>;
  // ReframeFields owns the snapshot Run button; never offer generic workflow execution.
  if (view.spec?.id === DEPTH_REFRAME_MODEL_ID) return notice;
  // Preserve existing previews without offering a run against the retired endpoint.
  if (view.spec?.id === 'scro:normal-estimation' && !view.spec.available) {
    return <p role="status" className="text-xs text-amber-300">{view.isZh
      ? '供應商服務中斷，法線圖估算已暫停。既有結果仍可使用。'
      : 'Normal Estimation is paused because the provider is unavailable. Existing results are still usable.'}</p>;
  }
  if (isGpuCanvasModelId(view.spec?.id) && view.spec?.available === false) {
    return <p role="status" className="text-xs text-amber-300">{view.isZh
      ? `${GPU_FEATURES_CLOSED_ERROR}既有結果仍可使用。`
      : 'This GPU feature is closed. Existing results are still usable.'}</p>;
  }
  const { id, onRunNode, isZh, isBusy, missingRequiredLabels, pendingOutfits, canRun, isRerun } = view;
  const restrictions = nodeRestrictionIssues({ id, type: 'model', position: { x: 0, y: 0 }, data: view.data }, view.edges, view.spec, view.catalog);
  const outdatedInputs = view.upstreamState?.length ? view.upstreamState : undefined;
  const run = () => outdatedInputs ? onRunNode(id, outdatedInputs) : onRunNode(id);
  // Invalid saved settings must not throw while the user repairs them.
  const motion = isMotionTool(view.spec.id);
  const priced = !motion || (view.spec.basePriceUsd != null && view.spec.available !== false && view.spec.runtimeStatus !== 'unavailable');
  const messages = motion && isZh ? restrictions.map(issue => {
    if (issue === 'Enter or connect a prompt.') return '請輸入提示詞或連接文字節點。';
    if (issue === 'Connect refImages.') return '請連接至少一張參考圖。';
    return issue;
  }) : restrictions;
  const eligible = canRun && priced && !view.referenceUploading && !restrictions.length;
  const runnable = eligible && view.upstreamState !== null;
  const missingTitle =
    missingRequiredLabels.length > 0
      ? `${isZh ? "缺少必要輸入：" : "Missing required inputs: "}${missingRequiredLabels.join(isZh ? "、" : ", ")}`
      : pendingOutfits.length > 0
        ? characterOutfitPendingMessage(pendingOutfits, isZh)
        : undefined;
  const waiting = view.status === "queued" && !view.data.lastJobId && view.edges.some(edge => edge.target === id);
  const runLabel = waiting || (!isBusy && view.upstreamState === null)
    ? isZh ? "等候上游完成…" : "Waiting for upstream…"
    : isBusy
    ? isZh
      ? "執行中…"
      : "Running…"
    : outdatedInputs ? (isZh ? '沿用現有版本執行' : 'Run with existing versions')
    : isRerun
      ? isZh
        ? "重新執行"
        : "Re-run"
      : isZh
        ? "執行"
        : "Run";

  return (
    <div className="flex flex-col gap-1.5">
      {notice}
      <CharacterOutfitPendingNotice pending={pendingOutfits} isZh={isZh} />
      {messages.length > 0 && <p role="alert" className="text-xs text-rose-300">{messages.join(' ')}</p>}
      <ModelNodeRecovery view={view} blocked={blocked} />
      <ModelNodeRunMenu id={id} isZh={isZh} disabled={!eligible} singleDisabled={!runnable} onRun={run}>
      <button
        type="button"
        disabled={!runnable && (isBusy || !missingRequiredLabels.length)}
        aria-disabled={runnable ? undefined : true}
        onClick={() => {
          if (runnable) return run();
          if (!missingRequiredLabels.length || isBusy) return;
          // An accessible blocked click explains the missing inputs without submitting.
          setBlocked(true);
          void import('@/presentation/components/analytics/track').then(({ track }) => {
            track('run_clicked');
            track('run_blocked_missing_input');
          }).catch(() => undefined);
        }}
        title={missingTitle}
        className={`nodrag flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[10px] px-3 py-2 text-center text-[12px] font-bold leading-tight transition ${
          !runnable
            ? "cursor-not-allowed bg-white/8 text-white/40"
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
        <span>{!priced ? (isZh ? '暫不可用' : 'Unavailable') : runLabel}</span>
      </button>
      </ModelNodeRunMenu>
    </div>
  );
}
