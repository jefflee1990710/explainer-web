"use client";

import { useContext, useRef, useState } from 'react';
import { CanvasAgentStatusContext } from './canvas-agent-status-context';
import { canvasDisplayStatus, canvasIssue, describeCanvasIssue } from '@/service/canvas/core/execution-issue';
import { Expand, X } from "lucide-react";
import type { CanvasNode } from "@/model/canvas";
import { isOutputStale } from "@/service/canvas/core/stale-outputs";
import { isExplainerPlannerNode } from "@/service/canvas/directors/explainer-planner";
import { isScroDirectorNode } from "@/service/canvas/directors/scro-director";
import { CanvasAgentNodeLink } from "./canvas-agent-node-link";

// Only show live outputs. Never fall back to prompt or tool inputs from an edit.
export function CanvasAgentResult({ node, isZh, onRerun }: { node: CanvasNode; isZh: boolean; onRerun?: (id: string) => void }) {
  const { data, id } = node;
  const name = data.label || data.fileName || id;
  const dialog = useRef<HTMLDialogElement>(null);
  const inline = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const url = data.outputUrl || data.mediaUrl;
  const kind = data.outputKind || data.mediaKind;
  const stale = isOutputStale(data);
  const live = useContext(CanvasAgentStatusContext)?.get(id);
  const status = data.mediaUpload?.phase === 'uploading' ? 'running' : data.mediaUpload?.phase ?? live ?? canvasDisplayStatus(data.status, undefined, stale);
  const busy = status === 'running' || status === 'queued';
  const waiting = status === 'waiting' || status === 'attention';
  const error = status === 'failed';
  const issue = error && !data.mediaUpload ? canvasIssue(data) : undefined;
  const progress = data.mediaUpload?.progress;
  const label = status === 'attention' ? (isZh ? '需要處理上游輸入' : 'Check upstream inputs')
    : waiting ? (isZh ? '等待上游' : 'Waiting for upstream')
    : error ? (isZh ? '失敗' : 'Failed') : status === 'queued' ? (isZh ? '排隊中' : 'Queued')
    : busy ? (isZh ? '執行中' : 'Running') : status === 'outdated' ? (isZh ? '已過期' : 'Outdated')
    : status === "completed" ? (isZh ? "已完成" : "Completed") : null;
  const preview = (large: boolean) => {
    if (kind === "text" && data.text) return <p className={`whitespace-pre-wrap break-words ${large ? "text-sm leading-6" : "line-clamp-4"}`}>{data.text}</p>;
    if (!url) return null;
    const style = `w-full rounded-md bg-black/30 object-contain ${large ? "max-h-[75vh]" : "max-h-40"}`;
    // eslint-disable-next-line @next/next/no-img-element -- live canvas media
    if (kind === "image") return <img src={url} alt={name} loading="lazy" className={style} />;
    if (kind === "video") return <video controls playsInline preload="metadata" src={url} className={style} aria-label={name} />;
    if (kind === "audio") return <audio controls preload="none" src={url} className="h-10 w-full" aria-label={name} />;
    return null;
  };
  const content = preview(false);
  return <li className="space-y-1.5 py-2 [overflow-wrap:anywhere]">
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1 font-medium"><CanvasAgentNodeLink ids={[id]} title={id}>{name}</CanvasAgentNodeLink></div>
      {label && <span className={error ? "text-rose-300" : "text-white/60"}>{label}</span>}
      {onRerun && (status === 'outdated' || issue?.retryable) && node.type === 'model' && !isExplainerPlannerNode(node) && !isScroDirectorNode(node) && (
        <button type="button" className="rounded px-1.5 py-1 font-semibold text-[#c6f24b] hover:bg-white/10"
          aria-label={`${isZh ? '重新執行' : 'Rerun'} · ${name}`}
          onClick={() => {
            // The workspace's single-node action can charge immediately.
            if (window.confirm(isZh ? `只重新執行「${name}」？將依實際用量扣除 credits。` : `Rerun only “${name}”? Credits will be charged based on usage.`)) onRerun(id);
          }}>{isZh ? '重新執行' : 'Rerun'}</button>
      )}
      {content && <button type="button" aria-label={`${isZh ? "放大預覽" : "Expand preview"} · ${name}`} className="rounded p-1 hover:bg-white/10" onClick={() => {
        inline.current?.querySelector<HTMLMediaElement>("audio, video")?.pause();
        setExpanded(true);
        dialog.current?.showModal();
      }}><Expand className="size-3.5" /></button>}
    </div>
    {busy && <progress max={100} value={progress} aria-label={name} className="block h-1 w-full accent-[#c6f24b]" />}
    {error && <p className="text-rose-200">{issue ? describeCanvasIssue(issue, isZh) : isZh ? '上傳失敗。請重新選取檔案。' : 'Upload failed. Select the file again.'}</p>}
    {content && <div ref={inline}>
      {(busy || error || waiting || stale) && <p className="mb-1 text-white/55">{isZh ? "先前的輸出" : "Previous output"}</p>}
      {content}
      <dialog ref={dialog} aria-label={name} onClose={() => setExpanded(false)} className="fixed inset-0 m-auto max-h-[90vh] w-[min(90vw,960px)] overflow-auto rounded-xl bg-[#15181f] p-4 text-white backdrop:bg-black/80">
        <div className="mb-3 flex items-center justify-between gap-2">{name}<button type="button" aria-label={isZh ? "關閉" : "Close"} onClick={() => dialog.current?.close()}><X className="size-5" /></button></div>
        {expanded && preview(true)}
      </dialog>
    </div>}
  </li>;
}
