"use client";

import { AlertCircle } from 'lucide-react';
import type { CanvasNodeData } from '@/model/canvas';
import { canvasIssue, describeCanvasIssue } from '@/service/canvas/core/execution-issue';

// Keep the full action and selectable support trace visible on compact cards.
export function ModelNodeFailedBanner({ data, isZh }: { data: CanvasNodeData; isZh: boolean }) {
  const issue = canvasIssue(data);
  return (
    <div role="alert" className="nodrag flex items-start gap-1.5 rounded-[10px] border border-rose-500/35 bg-rose-500/10 p-2 text-[11px] text-rose-200">
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
      <span className="select-text [overflow-wrap:anywhere]">{describeCanvasIssue(issue, isZh)}</span>
    </div>
  );
}
