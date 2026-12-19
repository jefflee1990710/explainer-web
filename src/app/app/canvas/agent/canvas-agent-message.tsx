"use client";

// One chat bubble in the canvas agent dock. Assistant replies show what changed on
// the canvas, an optional multiple-choice question, and, for the latest turn, an Undo button.

import type { CanvasGroup, CanvasNode } from "@/model/canvas";
import { displayModelText } from '@/service/canvas/core/model-display';
import { CanvasReferenceText, visibleReferenceText } from "./canvas-reference-text";
import { useState } from "react";
import { Check, Copy, RotateCcw } from "lucide-react";
import { Spinner } from "@/presentation/components/spinner";
import type { CanvasAgentOp, CanvasAgentQuestion as CanvasAgentQuestionData } from "@/model/canvas-agent";
import {
  type CanvasAgentCopy,
} from "@/app/app/canvas/agent/canvas-agent-copy";
import { CanvasAgentQuestion } from "@/app/app/canvas/agent/canvas-agent-question";
import { CanvasAgentReadme } from "@/app/app/canvas/agent/canvas-agent-readme";
import { CanvasAgentPlanPreview } from './canvas-agent-plan-preview';
import { CanvasAgentChangeScope } from './canvas-agent-change-scope';
import { CanvasAgentDocuments } from "./canvas-agent-documents";

export function CanvasAgentMessage({
  copy,
  isZh,
  role,
  text,
  imageUrls,
  nodes,
  groups,
  documents,
  ops,
  planPreview,
  variant = "normal",
  note,
  canUndo = false,
  undone = false,
  onUndo,
  onRetry,
  question,
  questionAnswered = false,
  questionDisabled = false,
  onAnswer,
  actions,
  runAction,
  onRerun,
}: {
  copy: CanvasAgentCopy;
  isZh: boolean;
  role: "user" | "assistant";
  text?: string;
  imageUrls?: readonly string[];
  nodes?: readonly CanvasNode[];
  groups?: readonly CanvasGroup[];
  documents?: readonly { url: string; name: string }[];
  ops?: CanvasAgentOp[];
  planPreview?: import('@/model/canvas-agent').CanvasAgentMessageDto['planPreview'];
  question?: CanvasAgentQuestionData;
  questionAnswered?: boolean;
  questionDisabled?: boolean;
  onAnswer?: (text: string) => void;
  variant?: "normal" | "pending" | "error";
  note?: string;
  canUndo?: boolean;
  undone?: boolean;
  onUndo?: () => void;
  onRetry?: () => void;
  actions?: React.ReactNode;
  runAction?: React.ReactNode;
  onRerun?: (id: string) => void;
}) {
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  if (text && role === 'assistant') text = displayModelText(text);
  const copyText = role === "user" ? visibleReferenceText(text ?? "") : text;
  const copyLabel = isZh ? "複製訊息" : "Copy message";
  const controls = <div className="flex items-center gap-2 text-xs text-white/60 transition-opacity [@media(hover:hover)]:opacity-0 group-hover/message:opacity-100 group-focus-within/message:opacity-100">
    {copyText && variant === "normal" && <button type="button" title={copyLabel} aria-label={copyLabel} className="rounded p-1 hover:bg-white/10 hover:text-white" onClick={async () => {
      try { await navigator.clipboard.writeText(copyText); setCopied("done"); }
      catch { setCopied("failed"); }
      window.setTimeout(() => setCopied(null), 1800);
    }}>{copied === "done" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}</button>}
    {copied && <span role="status">{copied === "done" ? (isZh ? "已複製" : "Copied") : (isZh ? "複製失敗" : "Copy failed")}</span>}
    {!ops?.length && !undone && canUndo && onUndo && <button type="button" onClick={onUndo} className="inline-flex items-center gap-1 rounded p-1 hover:bg-white/10 hover:text-white"><RotateCcw className="size-3.5" />{copy.undo}</button>}
    {actions}
  </div>;
  if (role === "user") {
    const photos = imageUrls ?? [];
    if (!text?.trim() && photos.length === 0 && !documents?.length) return null;
    return (
      <div className="group/message flex flex-col items-end gap-1">
        <div className="flex max-w-[86%] flex-col gap-1.5 rounded-2xl rounded-br-md border border-white/10 bg-[#242e40] px-3.5 py-2.5 [overflow-wrap:anywhere]">
          {photos.length > 0 ? (
            <div className="flex flex-wrap justify-end gap-1.5">
              {photos.map((url, index) => (
                // eslint-disable-next-line @next/next/no-img-element -- user upload on our blob host
                <img
                  key={`${url}-${index}`}
                  src={url}
                  alt=""
                  className="h-16 w-16 rounded-lg object-cover"
                />
              ))}
            </div>
          ) : null}
          {documents?.length ? <CanvasAgentDocuments documents={documents} /> : null}
          {text?.trim() ? (
            <p className="whitespace-pre-wrap break-words text-[14px] leading-[22px] text-white/95"><CanvasReferenceText text={text} nodes={nodes} groups={groups} compactContext /></p>
          ) : null}
        </div>
        {controls}
      </div>
    );
  }

  // The question card already shows this line, so the plain bubble would repeat it.
  const hideText = Boolean(question && text?.trim() === question.question.trim());

  return (
    <div className="group/message flex w-full min-w-0 flex-col items-start gap-2 text-[14px] leading-[22px] text-white/90 [overflow-wrap:anywhere]">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-100">
        {/* eslint-disable-next-line @next/next/no-img-element -- local Scro mark */}
        <img src="/logo-mark.png" alt="" className="size-5 object-contain" />Scro
      </div>
      {variant === "pending" ? (
        <p role="status" className="inline-flex items-center gap-2 text-white/60"><Spinner className="size-3.5" />{text}</p>
      ) : hideText ? null : (
        <div role={variant === "error" ? "alert" : undefined} className={`w-full min-w-0 ${variant === "error" ? "text-rose-200" : ""}`}>
          {text && <CanvasAgentReadme text={text} nodes={nodes} groups={groups} />}
          {variant === "error" && onRetry && <button type="button" onClick={onRetry} className="text-xs font-semibold underline underline-offset-2">{copy.retry}</button>}
        </div>
      )}
      {planPreview && !undone && <CanvasAgentPlanPreview plan={planPreview} isZh={isZh} />}
      {!undone && (ops?.length ? <CanvasAgentChangeScope ops={ops} isZh={isZh} nodes={nodes} groups={groups} runAction={runAction} onRerun={onRerun} onRollback={canUndo ? onUndo : undefined} /> : runAction)}
      {question && onAnswer && <CanvasAgentQuestion copy={copy} question={question} answered={questionAnswered} disabled={questionDisabled} onAnswer={onAnswer} />}
      {note && <span className="text-xs text-amber-300/80">{note}</span>}
      {undone && <span className="text-xs text-white/50">{copy.undone}</span>}
      {variant === "normal" && controls}
    </div>
  );
}
