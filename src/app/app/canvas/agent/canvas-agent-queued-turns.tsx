"use client";

import { X } from 'lucide-react';
import type { CanvasGroup, CanvasNode } from '@/model/canvas';
import type { QueuedCanvasAgentTurn } from './canvas-agent-turn-queue';
import { CanvasReferenceText } from './canvas-reference-text';

// Pending drafts remain removable without interrupting the active workspace update.
export function CanvasAgentQueuedTurns({ turns, paused, isZh, nodes, groups, onRemove }: {
  turns: readonly QueuedCanvasAgentTurn[];
  paused: boolean;
  isZh: boolean;
  nodes: readonly CanvasNode[];
  groups: readonly CanvasGroup[];
  onRemove: (id: number) => void;
}) {
  if (!turns.length) return null;
  const count = isZh ? `待送出 ${turns.length} 則訊息` : `${turns.length} ${turns.length === 1 ? 'message' : 'messages'} queued`;
  return <section aria-label={isZh ? '待送出訊息' : 'Queued messages'} className="mx-3 mb-2 max-h-36 shrink-0 overflow-y-auto rounded-lg border border-white/10 bg-white/5 p-2 text-xs">
    <p role="status" className="mb-1 text-white/60">{count}{paused && (
      isZh ? ' · 已暫停，請編輯、重試或跳過失敗訊息' : ' · Paused. Edit, retry or skip the failed message.'
    )}</p>
    <ol className="space-y-1">{turns.map(turn => <li key={turn.id} className="flex items-start gap-2 rounded bg-black/15 p-1.5">
      <div className="min-w-0 flex-1 text-white/80">
        <p className="line-clamp-2 break-words"><CanvasReferenceText text={turn.input.text} nodes={nodes} groups={groups} compactContext /></p>
        {!!turn.input.imageUrls?.length && <p className="text-white/50">{isZh ? `圖片：${turn.input.imageUrls.length}` : `Images: ${turn.input.imageUrls.length}`}</p>}
        {turn.input.documents?.map(doc => <p key={doc.url} className="truncate text-white/50">{doc.name}</p>)}
      </div>
      <button type="button" onClick={() => onRemove(turn.id)} aria-label={isZh ? '移除待送出訊息' : 'Remove queued message'} className="rounded p-1 text-white/60 hover:bg-white/10 hover:text-white"><X className="h-3.5 w-3.5" /></button>
    </li>)}</ol>
  </section>;
}
