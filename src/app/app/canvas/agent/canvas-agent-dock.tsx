"use client";

// Chat dock for the Scro canvas agent. It sits under the canvas or along the right
// edge. Graph edits come back as ops that the workspace replays onto the live canvas.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { loadOlderAgentMessagesAction } from '@/presentation/actions/canvas-workspace';
import type { CanvasEdge, CanvasGroup, CanvasNode } from "@/model/canvas";
import { CanvasAgentRunAffected } from './canvas-agent-run-affected';
import {
  clearCanvasAgentMessagesAction,
  type SendCanvasAgentMessageInput, type SendCanvasAgentMessageResult,
} from "@/presentation/actions/canvas-agent";
import {
  composeCanvasAgentMessage,
  formatCanvasAgentContext,
  type CanvasAgentContextRef,
} from "@/service/canvas-agent/context-block";
import type { CanvasAgentMessageDto } from "@/model/canvas-agent";
import { type CanvasAgentLanguage } from "@/model/canvas-agent";
import type { LocaleId } from "@/util/i18n/locales";
import {
  canvasAgentCopy,
  defaultCanvasAgentLanguage,
} from "@/app/app/canvas/agent/canvas-agent-copy";
import { CanvasAgentClearDialog } from "@/app/app/canvas/agent/canvas-agent-clear-dialog";
import { CanvasAgentContextChips } from "@/app/app/canvas/agent/canvas-agent-context-chips";
import { CanvasAgentComposer } from "@/app/app/canvas/agent/canvas-agent-composer";
import { useCanvasAgentTurnQueue } from './use-canvas-agent-turn-queue';
import { CanvasAgentQueuedTurns } from './canvas-agent-queued-turns';
import { useChatNotifications } from './use-chat-notifications';
import { CanvasConversationPanel } from './canvas-conversation-panel';
import { CanvasDockTabs, type DockTab } from './canvas-dock-tabs';
import { CanvasAgentEmpty } from "@/app/app/canvas/agent/canvas-agent-empty";
import {
  CanvasAgentHeader,
  type CanvasAgentDockSide,
} from "@/app/app/canvas/agent/canvas-agent-header";
import { CanvasAgentProposal } from './canvas-agent-proposal';
import { CanvasAgentExecutionConfirmation } from './canvas-agent-execution-confirmation';
import { Fragment } from 'react';
import { CanvasAgentMessage } from "@/app/app/canvas/agent/canvas-agent-message";
import {
  readCanvasAgentLanguage,
  subscribeCanvasAgentLanguage,
  writeCanvasAgentLanguage,
} from "@/app/app/canvas/agent/canvas-agent-prefs";

const HEIGHT_KEY = "scro.canvasAgent.height";
const WIDTH_KEY = "scro.canvasAgent.width";
const COLLAPSED_KEY = "scro.canvasAgent.collapsed";
export const CANVAS_AGENT_DOCK_SIDE_KEY = "scro.canvasAgent.side";
const MIN_HEIGHT = 160;
const MAX_HEIGHT = 520;
const DEFAULT_HEIGHT = 260;
const MIN_WIDTH = 320;
const MAX_WIDTH = 560;
const DEFAULT_WIDTH = 360;
const COLLAPSED_SIZE = 40;

export type { CanvasAgentDockSide };

type Phase = "thinking" | "applying";

export function CanvasAgentDock({
  locale,
  shortcut, drawerTab, onDrawerChange, onUnreadChange,
  canvasId,
  side,
  hidden = false,
  expandToken = 0,
  lockSide = false,
  initialMessages,
  initialHasMore = false,
  initialUndoId,
  onSendTurn,
  onConfirmExecution,
  onRunAffected,
  runDisabled,
  contextEdges,
  contextRefs,
  contextNodes,
  contextGroups,
  onRemoveContext,
  onContextConsumed,
  onUndo,
  onSideChange,
}: {
  locale: LocaleId;
  drawerTab?: DockTab | null;
  onDrawerChange?: (tab:DockTab|null)=>void;
  onUnreadChange?: (count:number)=>void;
  shortcut?: {target:DockTab; reference:string; seq:number}|null;
  canvasId: string;
  side: CanvasAgentDockSide;
  // Editor layout keeps the dock mounted but out of the layout.
  hidden?: boolean;
  // Increments when the user picks Agent so a previously collapsed chat opens.
  expandToken?: number;
  // Agent layout stays on the right edge.
  lockSide?: boolean;
  initialMessages: CanvasAgentMessageDto[];
  initialHasMore?: boolean;
  initialUndoId?: string;
  onSendTurn: (input:SendCanvasAgentMessageInput, onText?: (text: string) => void)=>Promise<SendCanvasAgentMessageResult>;
  onConfirmExecution: (messageId:string,quoteId:string)=>ReturnType<typeof import('@/presentation/actions/canvas-agent').confirmCanvasAgentExecutionAction>;
  onRunAffected: (nodeIds: string[]) => Promise<void>;
  runDisabled: boolean;
  contextEdges: readonly CanvasEdge[];
  contextRefs: readonly CanvasAgentContextRef[];
  contextNodes: readonly CanvasNode[];
  contextGroups: readonly CanvasGroup[];
  onRemoveContext: (ref: CanvasAgentContextRef) => void;
  onContextConsumed: () => void;
  onUndo: (messageId: string) => Promise<boolean>;
  onSideChange: (side: CanvasAgentDockSide) => void;
}) {
  const isZh = locale === "zh-Hant" || locale === "zh-Hans";
  const copy = canvasAgentCopy(isZh);

  const [localTab, setTab] = useState<DockTab>('assistant');
  const tab=drawerTab??localTab;
  const [messages, setMessages] = useState<CanvasAgentMessageDto[]>(initialMessages);
  const fallbackLanguage = defaultCanvasAgentLanguage(locale);
  // localStorage is the source of truth, so a reload or another canvas keeps the choice.
  const language = useSyncExternalStore(
    subscribeCanvasAgentLanguage,
    () => readCanvasAgentLanguage(fallbackLanguage),
    () => fallbackLanguage,
  );
  const [localCollapsed, setCollapsed] = useState(false);
  const collapsed=drawerTab===undefined && localCollapsed;
  const openRoom = useCallback(() => { setTab('conversation'); onDrawerChange?.('conversation'); setCollapsed(false); }, [onDrawerChange]);
  const notifications = useChatNotifications(canvasId, tab==='conversation' && !collapsed && !hidden, isZh, openRoom);
  useEffect(()=>{onUnreadChange?.(notifications.count);},[onUnreadChange,notifications.count]);
  const [motionReady, setMotionReady] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [height, setHeight] = useState(DEFAULT_HEIGHT);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [planFirst, setPlanFirst] = useState(false);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [applyingProposalId, setApplyingProposalId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState("");
  const [undoableId, setUndoableId] = useState<string | null>(initialUndoId??null);
  const turnLock=useRef(false);
  const [undoneIds, setUndoneIds] = useState<ReadonlySet<string>>(new Set());
  const [notes, setNotes] = useState<ReadonlyMap<string, string>>(new Map());
  const scrollRef = useRef<HTMLDivElement>(null);
  const seenContextCount = useRef(contextRefs.length);
  const runQueuedTurn = useCallback(async (input: SendCanvasAgentMessageInput, onText: (text: string) => void) => {
    turnLock.current = true;
    setPhase('thinking');
    try {
      const res = await onSendTurn(input, onText);
      if (!res.ok) return false;
      setMessages(prev => [...prev, res.user, res.reply]);
      setUndoableId(res.undoId ?? null);
      if (res.conflicts) setNotes(prev => new Map(prev).set(res.reply.id, copy.skipped(res.conflicts!)));
      return true;
    } finally {
      turnLock.current = false;
      setPhase(null);
    }
  }, [onSendTurn, copy]);
  const canStartTurn = useCallback(() => !turnLock.current && !clearing && phase === null, [clearing, phase]);
  const turnQueue = useCanvasAgentTurnQueue(runQueuedTurn, canStartTurn);
  const pending = (turnQueue.active ?? turnQueue.failed)?.input ?? null;
  const failed = turnQueue.failed;
  const busy = phase !== null || turnQueue.active !== null;
  const hasQueue = turnQueue.waiting.length > 0 || failed !== null;
  // Keep a single live run action next to the latest applied graph change.
  const latestEditId = [...messages].reverse().find(message =>
    message.role === 'assistant' && message.ops?.length && !message.proposal &&
    !message.undone && !undoneIds.has(message.id))?.id;

  // A new right-click chip opens the dock so the user can see what they attached.
  useEffect(() => {
    if (contextRefs.length > seenContextCount.current) {
      setCollapsed(false);
      window.localStorage.setItem(COLLAPSED_KEY, "0");
    }
    seenContextCount.current = contextRefs.length;
  }, [contextRefs.length]);

  // Saved dock preferences are read after mount so server and client HTML match.
  useEffect(() => {
    const savedHeight = Number(window.localStorage.getItem(HEIGHT_KEY));
    const savedWidth = Number(window.localStorage.getItem(WIDTH_KEY));
    const savedCollapsed = window.localStorage.getItem(COLLAPSED_KEY) === "1";
    /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from localStorage */
    if (Number.isFinite(savedHeight) && savedHeight >= MIN_HEIGHT) {
      setHeight(Math.min(MAX_HEIGHT, savedHeight));
    }
    if (Number.isFinite(savedWidth) && savedWidth >= MIN_WIDTH) {
      setWidth(Math.min(MAX_WIDTH, savedWidth));
    }
    setCollapsed(savedCollapsed);
    /* eslint-enable react-hooks/set-state-in-effect */
    const frame = window.requestAnimationFrame(() => setMotionReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, [lockSide]);

  useEffect(() => {
    if (expandToken === 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- parent asked the chat to open
    setCollapsed(false);
    window.localStorage.setItem(COLLAPSED_KEY, "0");
  }, [expandToken]);

  const [hasMore, setHasMore] = useState(initialHasMore);
  const [historyStatus, setHistoryStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const historyEpoch = useRef(0);
  const distanceFromBottom = useRef<number | null>(null);
  const newestId = messages.at(-1)?.id;

  async function loadOlder() {
    const oldest = messages[0];
    if (!oldest || !hasMore || historyStatus === 'loading' || clearing) return;
    const epoch = ++historyEpoch.current;
    setHistoryStatus('loading');
    try {
      const page = await loadOlderAgentMessagesAction(canvasId, { id: oldest.id, createdAt: oldest.createdAt });
      if (epoch !== historyEpoch.current) return;
      const scroll = scrollRef.current;
      if (scroll) distanceFromBottom.current = scroll.scrollHeight - scroll.scrollTop;
      setMessages(current => [...page.messages, ...current]);
      setHasMore(page.hasMore);
      setHistoryStatus('idle');
    } catch {
      if (epoch === historyEpoch.current) setHistoryStatus('error');
    }
  }

  // Prepending history should keep the current message at the same screen position.
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (scroll && distanceFromBottom.current !== null) {
      scroll.scrollTop = scroll.scrollHeight - distanceFromBottom.current;
    }
    distanceFromBottom.current = null;
  }, [messages]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [newestId, pending, failed, phase, turnQueue.provisional, turnQueue.waiting]);

  const changeLanguage = useCallback((next: CanvasAgentLanguage) => {
    writeCanvasAgentLanguage(next);
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      window.localStorage.setItem(COLLAPSED_KEY, prev ? "0" : "1");
      return !prev;
    });
  }, []);

  const toggleSide = useCallback(() => {
    onSideChange(side === "bottom" ? "right" : "bottom");
  }, [onSideChange, side]);

  // Drag the top edge (bottom dock) or the left edge (right dock) to resize.
  const startResize = useCallback(
    (event: React.PointerEvent) => {
      event.preventDefault();
      setResizing(true);
      const horizontal = side === "right";
      const start = horizontal ? event.clientX : event.clientY;
      const startSize = horizontal ? width : height;
      const min = horizontal ? MIN_WIDTH : MIN_HEIGHT;
      const max = horizontal ? MAX_WIDTH : MAX_HEIGHT;
      let latest = startSize;
      const onMove = (move: PointerEvent) => {
        const pointer = horizontal ? move.clientX : move.clientY;
        latest = Math.min(max, Math.max(min, startSize + (start - pointer)));
        if (horizontal) setWidth(latest);
        else setHeight(latest);
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        setResizing(false);
        window.localStorage.setItem(horizontal ? WIDTH_KEY : HEIGHT_KEY, String(Math.round(latest)));
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [height, side, width],
  );

  const send = useCallback(
    (text: string, imageUrls: string[] = [], documents: { url: string; name: string }[] = []) => {
      if (clearing) return;
      const message = composeCanvasAgentMessage(
        text,
        formatCanvasAgentContext(contextRefs, contextNodes, contextGroups),
      );
      if (!message.trim() && imageUrls.length === 0 && documents.length === 0) return;
      // Capture context and preferences now; retries reuse this exact input.
      turnQueue.queue.enqueue({ canvasId, text: message, planFirst, language,
        ...(imageUrls.length ? { imageUrls } : {}),
        ...(documents.length ? { documents } : {}),
      });
      onContextConsumed();
    },
    [clearing, canvasId, contextGroups, contextNodes, contextRefs, planFirst, language, onContextConsumed, turnQueue.queue],
  );

  // Reuse the workspace save barrier and graph reconciliation, including local edits.
  async function decide(messageId:string, selected:number[]|null) {
    if (turnLock.current || busy || clearing) return;
    turnLock.current = true;
    setApplyingProposalId(messageId);
    setNotes(prev=>{const next=new Map(prev);next.delete(messageId);return next;});
    setPhase('applying');
    try {
      const result = await onSendTurn({canvasId,language,text:'',decision:{messageId,selected}});
      if (!result.ok) {
        setNotes(prev=>new Map(prev).set(messageId,isZh?'無法套用：提案可能已過期、畫布已變更或權限不足。請重新要求提案。':result.error));
        return;
      }
      setMessages(prev=>prev.map(m=>m.id===messageId ? result.reply : m));
      setUndoableId(result.undoId ?? null);
      setNotes(prev=>new Map(prev).set(messageId,result.conflicts ? copy.skipped(result.conflicts) : ''));
    } catch {
      setNotes(prev=>new Map(prev).set(messageId,copy.error));
    } finally {
      turnLock.current = false;
      setApplyingProposalId(null);
      setPhase(null);
    }
  }

  const undo = useCallback(
    async (messageId: string) => {
      if (turnLock.current || busy || clearing) return;
      turnLock.current = true;
      setPhase("applying");
      try {
        if (!(await onUndo(messageId))) {
          setNotes((prev) =>
            new Map(prev).set(
              messageId,
              isZh
                ? "畫布已變更，無法安全復原。"
                : "The canvas changed. Undo could not be applied safely.",
            ),
          );
          return;
        }
        setUndoableId(null);
        setUndoneIds((prev) => new Set(prev).add(messageId));
      } catch {
        setNotes((prev) => new Map(prev).set(messageId, copy.error));
      } finally {
        turnLock.current = false;
        setPhase(null);
      }
    },
    [copy.error, isZh, onUndo, busy, clearing],
  );

  const clear = useCallback(async () => {
    if (turnLock.current || busy || hasQueue || clearing) return;
    setClearing(true);
    setClearError("");
    try {
      const res = await clearCanvasAgentMessagesAction(canvasId);
      if (!res.ok) {
        setClearError(copy.clearError);
        return;
      }
      historyEpoch.current++;
      setHasMore(false);
      setHistoryStatus('idle');
      setMessages([]);
      setUndoableId(null);
      setNotes(new Map());
      setConfirmClear(false);
    } catch {
      setClearError(copy.clearError);
    } finally {
      setClearing(false);
    }
  }, [canvasId, copy.clearError, busy, hasQueue, clearing]);

  const placedRight = side === "right";
  const slide = motionReady && !resizing;
  const headerProps = {
    copy,
    language,
    side,
    busy: busy || clearing || hasQueue,
    hasMessages: tab === 'assistant' && messages.length > 0,
    onLanguageChange: changeLanguage,
    lockSide,
    onToggleSide: toggleSide,
    onClear: () => {
      setClearError("");
      setConfirmClear(true);
    },
    onToggleCollapsed: onDrawerChange ? ()=>onDrawerChange(null) : toggleCollapsed,
  };

  return (
    <div
      className={
        hidden
          ? "hidden"
          : placedRight
            ? `relative h-full min-h-0 shrink-0 overflow-hidden border-l border-white/10 bg-[#0e121a] ${slide ? "transition-[width] duration-300 ease-out motion-reduce:transition-none" : ""}`
            : `relative flex shrink-0 flex-col overflow-hidden border-t border-white/10 bg-[#0e121a] ${slide ? "transition-[height] duration-300 ease-out motion-reduce:transition-none" : ""}`
      }
      style={
        placedRight
          ? { width: collapsed ? COLLAPSED_SIZE : width }
          : { height: collapsed ? COLLAPSED_SIZE : height }
      }
    >
      {placedRight ? (
        <div
          className={`absolute inset-y-0 right-0 z-20 flex w-10 flex-col bg-[#0e121a] ${slide ? "transition-opacity duration-200 ease-out motion-reduce:transition-none" : ""} ${collapsed ? "opacity-100 delay-100" : "pointer-events-none opacity-0 delay-0"}`}
          aria-hidden={!collapsed}
          inert={collapsed ? undefined : true}
        >
          <CanvasAgentHeader {...headerProps} collapsed />
        </div>
      ) : null}

      <div
        className={
          placedRight
            ? `absolute inset-y-0 right-0 z-10 flex min-h-0 flex-col bg-[#0e121a] ${collapsed ? "pointer-events-none" : ""}`
            : "flex min-h-0 min-w-0 flex-1 flex-col"
        }
        style={placedRight ? { width } : undefined}
        inert={placedRight && collapsed ? true : undefined}
      >
      {!collapsed ? (
        <div
          role="separator"
          aria-orientation={placedRight ? "vertical" : "horizontal"}
          onPointerDown={startResize}
          className={
            placedRight
              ? "absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize hover:bg-[#c6f24b]/30"
              : "absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize hover:bg-[#c6f24b]/30"
          }
        />
      ) : null}

      {drawerTab==='conversation' ? <header className="flex h-10 shrink-0 items-center justify-between border-b border-white/10 px-3 text-sm font-bold">{isZh?'協作聊天室':'Collab Chatroom'}<button type="button" aria-label={isZh?'收合':'Close'} onClick={()=>onDrawerChange?.(null)}>×</button></header> : <CanvasAgentHeader {...headerProps} collapsed={placedRight ? false : collapsed} />}

      {drawerTab===undefined && !collapsed && <CanvasDockTabs tab={tab} select={setTab} isZh={isZh} unread={notifications.count} />}
      {tab==='conversation' && !collapsed && notifications.permission==='default' && <button type="button" onClick={()=>void notifications.enable()} className="self-end px-3 py-1 text-xs text-[#c6f24b]">{isZh?'啟用桌面通知':'Enable desktop notifications'}</button>}
      <CanvasConversationPanel nodes={contextNodes} groups={contextGroups} insert={shortcut?.target==='conversation'?shortcut:null} key={canvasId} canvasId={canvasId} active={tab==='conversation' && !collapsed && !hidden} isZh={isZh} />
      <div className={tab==='assistant'?'flex min-h-0 flex-1 flex-col':'hidden'}>
      {confirmClear ? (
        <CanvasAgentClearDialog
          copy={copy}
          clearing={clearing}
          error={clearError}
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => void clear()}
        />
      ) : null}

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
            {hasMore && (
              <button type="button" onClick={() => void loadOlder()} disabled={clearing || historyStatus === 'loading'}
                className="mx-auto block rounded-md px-3 py-1 text-xs opacity-75 hover:opacity-100 disabled:opacity-50">
                {historyStatus === 'loading' ? (isZh ? '載入中…' : 'Loading…')
                  : historyStatus === 'error' ? (isZh ? '載入失敗，重試' : 'Could not load. Retry')
                  : (isZh ? '載入較早訊息' : 'Load earlier messages')}
              </button>
            )}
            {messages.length === 0 && !pending ? (
              <CanvasAgentEmpty copy={copy} disabled={busy} onPick={(text) => void send(text)} />
            ) : null}

            {messages.map((message, index) => (
              <Fragment key={message.id}>
              <CanvasAgentMessage
                copy={copy}
                isZh={isZh}
                role={message.role}
                nodes={contextNodes}
                groups={contextGroups}
                text={message.text}
                imageUrls={message.imageUrls}
                documents={message.documents}
                planPreview={message.planPreview}
                ops={message.ops}
                question={message.question}
                questionAnswered={index < messages.length - 1 || pending !== null}
                questionDisabled={busy}
                onAnswer={(answer) => void send(answer)}
                note={notes.get(message.id) ?? (message.conflicts ? copy.skipped(message.conflicts) : undefined)}
                canUndo={message.id === undoableId && !busy}
                undone={Boolean(message.undone) || undoneIds.has(message.id)}
                onUndo={() => void undo(message.id)}
              />
              {message.id === latestEditId && <CanvasAgentRunAffected
                message={message} nodes={contextNodes} edges={contextEdges} isZh={isZh}
                disabled={busy || clearing || runDisabled} onRun={onRunAffected}
              />}
              {message.proposal && <CanvasAgentProposal proposal={message.proposal} isZh={isZh} disabled={busy || clearing} applying={applyingProposalId===message.id} note={notes.get(message.id)} onDecision={selected=>void decide(message.id,selected)} />}
              {message.executionQuote ? <CanvasAgentExecutionConfirmation onConfirm={onConfirmExecution} messageId={message.id} quote={message.executionQuote} confirmed={message.executionConfirmed} disabled={busy} isZh={isZh} /> : null}
              </Fragment>
            ))}

            {pending ? (
              <>
                <CanvasAgentMessage
                  copy={copy}
                  isZh={isZh}
                  role="user"
                  nodes={contextNodes}
                  groups={contextGroups}
                  text={pending.text}
                  imageUrls={pending.imageUrls}
                  documents={pending.documents}
                />
                {failed ? (
                  <CanvasAgentMessage
                    copy={copy}
                    isZh={isZh}
                    role="assistant"
                    variant="error"
                    text={copy.error}
                    onRetry={() => turnQueue.queue.retry()}
                  />
                ) : null}
              </>
            ) : null}

            {turnQueue.active && turnQueue.provisional ? (
              <CanvasAgentMessage copy={copy} isZh={isZh} role="assistant" text={turnQueue.provisional} note={isZh ? '處理中，尚未儲存' : 'Processing · not saved yet'} />
            ) : null}
            {phase ? (
              <CanvasAgentMessage
                copy={copy}
                isZh={isZh}
                role="assistant"
                variant="pending"
                text={phase === "thinking" ? copy.thinking : copy.applying}
              />
            ) : null}
          </div>

          <CanvasAgentQueuedTurns turns={turnQueue.waiting} paused={failed !== null} isZh={isZh} nodes={contextNodes} groups={contextGroups} onRemove={id => turnQueue.queue.remove(id)} />
          <label className="mx-3 flex cursor-pointer items-center gap-2 text-xs text-white/75">
            <input type="checkbox" className="accent-[#c6f24b]" checked={planFirst} disabled={clearing} onChange={e=>setPlanFirst(e.target.checked)} />
            {isZh?'先看提案再修改畫布':'Plan first · Review edits before applying'}
          </label>
          <CanvasAgentContextChips
            refs={contextRefs}
            nodes={contextNodes}
            groups={contextGroups}
            isZh={isZh}
            onRemove={onRemoveContext}
          />
          <CanvasAgentComposer nodes={contextNodes} groups={contextGroups} insert={tab === 'assistant' && !collapsed && !hidden && shortcut?.target === 'assistant' ? shortcut : null} isZh={isZh} copy={copy} busy={busy || hasQueue} clearing={clearing} onSend={(text, imageUrls, documents) => void send(text, imageUrls, documents)} />
      </div>
      </div>
    </div>
  );
}
