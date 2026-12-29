"use client";

// Chat dock for the Scro canvas agent. It sits under the canvas or along the right
// edge. Graph edits come back as ops that the workspace replays onto the live canvas.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { recordCanvasMilestone } from '@/presentation/actions/canvas-milestone';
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
import { DEFAULT_CANVAS_AGENT_THREAD_ID, type CanvasAgentLanguage } from "@/model/canvas-agent";
import type { LocaleId } from "@/util/i18n/locales";
import {
  canvasAgentCopy,
  defaultCanvasAgentLanguage,
} from "@/app/app/canvas/agent/canvas-agent-copy";
import { CanvasAgentClearDialog } from "@/app/app/canvas/agent/canvas-agent-clear-dialog";
import { CanvasAgentContextChips } from "@/app/app/canvas/agent/canvas-agent-context-chips";
import { CanvasAgentThreads } from './canvas-agent-threads';
import { CanvasVideoReviewActions } from './canvas-video-review-actions';
import { CanvasAgentPins } from './canvas-agent-pins';
import { CanvasAgentProgress } from './canvas-agent-progress';
import { visibleAgentQuote } from './visible-agent-quote';
import { useAgentActivity } from './use-agent-activity';
import { CanvasAgentComposer, type CanvasAgentDraft } from "@/app/app/canvas/agent/canvas-agent-composer";
import { useCanvasAgentTurnQueue } from './use-canvas-agent-turn-queue';
import { CanvasAgentQueuedTurns } from './canvas-agent-queued-turns';
import { useChatNotifications } from './use-chat-notifications';
import { MessagesSquare, X } from 'lucide-react';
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
  shortcut, budgetDraft, drawerTab, onDrawerChange, onUnreadChange,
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
  onRerunNode,
  nodeActivity,
  runDisabled,
  contextEdges,
  contextRefs,
  contextNodes,
  models,
  selectedIds,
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
  budgetDraft?: { text: string };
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
  onSendTurn: (input:SendCanvasAgentMessageInput, onText?: (text: string) => void, onProgress?: (label: string) => void)=>Promise<SendCanvasAgentMessageResult>;
  onConfirmExecution: (messageId:string,quoteId:string,threadId:string,ids:string[])=>ReturnType<typeof import('@/presentation/actions/canvas-agent').confirmCanvasAgentExecutionAction>;
  onRunAffected: (nodeIds: string[]) => Promise<void>;
  onRerunNode: (nodeId: string) => Promise<void>;
  nodeActivity?: React.ReactNode;
  runDisabled: boolean;
  contextEdges: readonly CanvasEdge[];
  contextRefs: readonly CanvasAgentContextRef[];
  models?: readonly import('@/model/canvas-model').CanvasModelSpec[];
  selectedIds: readonly string[];
  contextNodes: readonly CanvasNode[];
  contextGroups: readonly CanvasGroup[];
  onRemoveContext: (ref: CanvasAgentContextRef) => void;
  onContextConsumed: () => void;
  onUndo: (messageId: string, threadId: string) => Promise<boolean>;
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
  const [threadId, setThreadId] = useState(DEFAULT_CANVAS_AGENT_THREAD_ID);
  const [switching, setSwitching] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [draft, setDraft] = useState<(CanvasAgentDraft & { failedId?: number }) | null>(null);
  const draftSeq = useRef(0);
  const seenBudget = useRef<typeof budgetDraft>(undefined);
  useEffect(() => {
    if (!budgetDraft || seenBudget.current === budgetDraft) return;
    seenBudget.current = budgetDraft;
    setDraft({ ...budgetDraft, planFirst: true, seq: ++draftSeq.current });
  }, [budgetDraft]);
  const [previousShortcut, setPreviousShortcut] = useState<number>();
  const [editingFailed, setEditingFailed] = useState(false);
  const [executing, setExecuting] = useState(false);
  const { attempt, activity, stop, resetActivity } = useAgentActivity(canvasId, onSendTurn);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [applyingProposalId, setApplyingProposalId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [deleting, setClearing] = useState(false);
  const clearing = deleting || switching;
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
      const res = await attempt(input, onText);
      if (!res.ok) return false;
      setMessages(prev => [...prev, res.user, res.reply]);
      setUndoableId(res.undoId ?? null);
      if (res.conflicts) setNotes(prev => new Map(prev).set(res.reply.id, copy.skipped(res.conflicts!)));
      return true;
    } finally {
      turnLock.current = false;
      setPhase(null);
    }
  }, [attempt, copy]);
  const canStartTurn = useCallback(() => !turnLock.current && !clearing && !executing && phase === null, [clearing, executing, phase]);
  const turnQueue = useCanvasAgentTurnQueue(runQueuedTurn, canStartTurn);
  const pending = (turnQueue.active ?? turnQueue.failed)?.input ?? null;
  const failed = turnQueue.failed;
  const busy = executing || phase !== null || turnQueue.active !== null;
  const hasQueue = turnQueue.waiting.length > 0 || failed !== null;
  const locked = busy || clearing || hasQueue || confirmClear;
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
  const following = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  function latest() {
    following.current = true;
    setShowLatest(false);
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }

  function switchThread(id: string, page: { messages: CanvasAgentMessageDto[]; hasMore: boolean; undoId?: string | null }) {
    // Older pages may still be in flight when a different conversation opens.
    historyEpoch.current++;
    distanceFromBottom.current = null;
    setThreadId(id);
    setPreviousShortcut(shortcut?.seq);
    setMessages(page.messages);
    setHasMore(page.hasMore);
    setHistoryStatus('idle');
    setUndoableId(page.undoId ?? null);
    setUndoneIds(new Set());
    setNotes(new Map());
    setDraft(null);
    setEditingFailed(false);
    setConfirmClear(false);
    setClearError('');
    resetActivity();
    onContextConsumed();
    latest();
  }

  async function loadOlder() {
    const oldest = messages[0];
    if (!oldest || !hasMore || historyStatus === 'loading' || clearing) return;
    const epoch = ++historyEpoch.current;
    setHistoryStatus('loading');
    try {
      const page = await loadOlderAgentMessagesAction(canvasId, { id: oldest.id, createdAt: oldest.createdAt }, threadId);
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

  // New turns and streamed text always resume following, even after scrolling up.
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const anchor = distanceFromBottom.current;
    distanceFromBottom.current = null;
    if (!scroll || hidden || collapsed || tab !== 'assistant') return;
    if (anchor !== null) {
      // Loading earlier history should preserve the reader's position.
      scroll.scrollTop = scroll.scrollHeight - anchor;
      return;
    }
    following.current = true;
    scroll.scrollTop = scroll.scrollHeight;
  }, [messages, pending, failed, phase, turnQueue.provisional, turnQueue.waiting, activity, hidden, tab, collapsed, threadId]);

  // The drawer and media can finish sizing after the initial layout on reload.
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll || hidden || collapsed || tab !== 'assistant') return;
    const align = () => {
      if (following.current) scroll.scrollTop = scroll.scrollHeight;
    };
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(align);
    observer?.observe(scroll);
    scroll.addEventListener('load', align, true);
    return () => {
      observer?.disconnect();
      scroll.removeEventListener('load', align, true);
    };
  }, [hidden, collapsed, tab, threadId]);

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
    (text: string, imageUrls: string[] = [], documents: { url: string; name: string }[] = [], planFirst = false) => {
      if (clearing || confirmClear) return false;
      const message = composeCanvasAgentMessage(
        text,
        formatCanvasAgentContext(contextRefs, contextNodes, contextGroups),
      );
      if (!message.trim() && imageUrls.length === 0 && documents.length === 0) return false;
      if (!editingFailed) void recordCanvasMilestone('assistant_first_message').catch(() => undefined);
      // Only dedicated review shortcuts submit read-only requests.
      const input = { canvasId, threadId, text: message, language,
        planFirst, askOnly: false,
        ...(imageUrls.length ? { imageUrls } : {}),
        ...(documents.length ? { documents } : {}),
      };
      if (editingFailed) {
        if (!turnQueue.queue.replaceFailed(input)) return false;
        setEditingFailed(false);
      } else turnQueue.queue.enqueue(input);
      onContextConsumed();
      return true;
    },
    [clearing, confirmClear, canvasId, threadId, contextGroups, contextNodes, contextRefs, editingFailed, language, onContextConsumed, turnQueue.queue],
  );

  // Reuse the workspace save barrier and graph reconciliation, including local edits.
  async function decide(messageId:string, selected:number[]|null) {
    if (turnLock.current || busy || clearing) return;
    turnLock.current = true;
    setApplyingProposalId(messageId);
    setNotes(prev=>{const next=new Map(prev);next.delete(messageId);return next;});
    setPhase('applying');
    try {
      const result = await onSendTurn({canvasId,threadId,language,text:'',decision:{messageId,selected}});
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
        if (!(await onUndo(messageId, threadId))) {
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
    [copy.error, isZh, onUndo, busy, clearing, threadId],
  );

  async function clear() {
    if (turnLock.current || busy || hasQueue || clearing) return;
    setClearing(true);
    setClearError("");
    try {
      const res = await clearCanvasAgentMessagesAction(canvasId, threadId);
      if (!res.ok) {
        setClearError(copy.clearError);
        return;
      }
      switchThread(threadId, { messages: [], hasMore: false });
    } catch {
      setClearError(copy.clearError);
    } finally {
      setClearing(false);
    }
  }

  const placedRight = side === "right";
  const slide = motionReady && !resizing;
  const headerProps = {
    copy,
    language,
    side,
    busy: locked,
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

      {drawerTab==='conversation' ? (
        <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-white/10 px-3 text-sm font-semibold">
          <MessagesSquare aria-hidden className="size-8 rounded-xl bg-[#c6f24b]/10 p-1.5 text-[#c6f24b]"/>
          {isZh ? '協作聊天室' : 'Collab Chatroom'}
          <button type="button" className="ml-auto grid size-9 cursor-pointer place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-lime-300" aria-label={isZh?'收合':'Close'} onClick={()=>onDrawerChange?.(null)}><X size={17}/></button>
        </header>
      ) : <CanvasAgentHeader {...headerProps} collapsed={placedRight ? false : collapsed} />}

      {drawerTab===undefined && !collapsed && <CanvasDockTabs tab={tab} select={setTab} isZh={isZh} unread={notifications.count} />}
      {tab==='conversation' && !collapsed && notifications.permission==='default' && <button type="button" onClick={()=>void notifications.enable()} className="self-end px-3 py-1 text-xs text-[#c6f24b]">{isZh?'啟用桌面通知':'Enable desktop notifications'}</button>}
      {tab === 'conversation' && !collapsed && nodeActivity}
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

      <div className="flex items-center justify-between px-3">
        <CanvasAgentThreads canvasId={canvasId} threadId={threadId} isZh={isZh} disabled={locked || dirty}
          onLoading={setSwitching} onSwitch={switchThread} />
        {switching && <span role="status" className="text-xs text-white/60">{isZh ? '載入中…' : 'Loading…'}</span>}
      </div>
      <CanvasAgentPins key={`pins:${threadId}`} canvasId={canvasId} threadId={threadId} messages={messages} isZh={isZh} disabled={clearing || confirmClear}>
        {pin => <div className="relative min-h-0 flex-1">
          <div ref={scrollRef} className="h-full space-y-5 overflow-y-auto overscroll-contain px-4 py-4 [overflow-anchor:none]"
            onScroll={({ currentTarget: el }) => {
              following.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 60;
              setShowLatest(!following.current);
            }}>
            {hasMore && (
              <button type="button" onClick={() => void loadOlder()} disabled={clearing || historyStatus === 'loading'}
                className="mx-auto block rounded-md px-3 py-1 text-xs opacity-75 hover:opacity-100 disabled:opacity-50">
                {historyStatus === 'loading' ? (isZh ? '載入中…' : 'Loading…')
                  : historyStatus === 'error' ? (isZh ? '載入失敗，重試' : 'Could not load. Retry')
                  : (isZh ? '載入較早訊息' : 'Load earlier messages')}
              </button>
            )}
            {messages.length === 0 && !pending ? (
              <CanvasAgentEmpty copy={copy} nodes={contextNodes} selectedIds={selectedIds} disabled={locked}
                onPick={text => {
                  // Keep contextual suggestions editable on populated canvases.
                  if (contextNodes.length) setDraft({ text, seq: ++draftSeq.current });
                  else send(text);
                }} />
            ) : null}

            {messages.map((message, index) => (
              <Fragment key={message.id}>
              {message.activity && <CanvasAgentProgress {...message.activity} isZh={isZh} />}
              <CanvasAgentMessage
                copy={copy}
                isZh={isZh}
                role={message.role}
                nodes={contextNodes}
                groups={contextGroups}
                text={visibleAgentQuote(message)}
                imageUrls={message.imageUrls}
                documents={message.documents}
                planPreview={message.planPreview}
                ops={message.ops}
                question={message.question}
                questionAnswered={index < messages.length - 1 || pending !== null}
                questionDisabled={locked}
                onAnswer={(answer) => void send(answer)}
                note={notes.get(message.id) ?? (message.conflicts ? copy.skipped(message.conflicts) : undefined)}
                canUndo={message.id === undoableId && !locked}
                undone={Boolean(message.undone) || undoneIds.has(message.id)}
                onUndo={() => void undo(message.id)}
                actions={<>
                  {pin(message)}
                  {message.role === 'user' && <button type="button" disabled={clearing || confirmClear || editingFailed || !!failed}
                    className="rounded p-1 hover:bg-white/10 hover:text-white disabled:opacity-40"
                    onClick={() => setDraft({ text: message.text, imageUrls: message.imageUrls, documents: message.documents, seq: ++draftSeq.current })}>
                    {isZh ? '編輯後重送' : 'Edit & resend'}
                  </button>}
                </>}
                onRerun={message.role === 'assistant' && !message.proposal && !locked && !runDisabled ? async id => {
                  setExecuting(true);
                  try { await onRerunNode(id); } finally { setExecuting(false); }
                } : undefined}
                runAction={message.id === latestEditId && <CanvasAgentRunAffected
                  message={message} nodes={contextNodes} edges={contextEdges} isZh={isZh}
                  disabled={locked || runDisabled} onRun={async ids => {
                    setExecuting(true);
                    try { await onRunAffected(ids); } finally { setExecuting(false); }
                  }} />}
              />
              {message.proposal && <CanvasAgentProposal proposal={message.proposal} isZh={isZh} disabled={locked} applying={applyingProposalId===message.id} note={notes.get(message.id)} onDecision={selected=>void decide(message.id,selected)} />}
              {message.executionQuote ? <CanvasAgentExecutionConfirmation nodes={contextNodes} onReview={ids => {
                turnQueue.queue.enqueue({canvasId, threadId, language, askOnly:true, planFirst:false,
                  text: (isZh ? '自動品質檢查。請用 evaluate_generation 依照原始要求及各節點提示詞檢查以下輸出，列出證據和修正建議。' : 'Automatic quality review. Use evaluate_generation against the brief and node prompts. Report evidence and suggested corrections for these outputs. ') + JSON.stringify(ids)});
              }} onConfirm={async (id, quote, ids) => {
                setExecuting(true);
                try { return await onConfirmExecution(id, quote, threadId, ids); } finally { setExecuting(false); }
              }} messageId={message.id} quote={message.executionQuote} confirmed={message.executionConfirmed} disabled={locked} isZh={isZh} /> : null}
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
                {activity && <CanvasAgentProgress key={activity.turnId + Boolean(activity.finishedAt)} {...activity} isZh={isZh} />}
                {activity?.stopFailed && <p role="alert" className="text-xs text-amber-200">{isZh ? '未能停止，正在等待結果。' : 'Could not stop. Waiting for the result.'}</p>}
                {failed && <div role="alert" className="space-y-2 rounded-lg bg-white/5 p-3 text-xs text-amber-200">
                  <p>{activity?.stopped ? (isZh ? '已停止回覆。' : 'Response stopped.') : copy.error}</p>
                  {!editingFailed && <div className="flex gap-4 text-[#c6f24b]">
                    <button type="button" onClick={() => turnQueue.queue.retry()}>{copy.retry}</button>
                    <button type="button" onClick={() => setDraft({ ...failed.input, failedId: failed.id, seq: ++draftSeq.current })}>
                      {isZh ? '編輯' : 'Edit'}
                    </button>
                    <button type="button" onClick={() => {
                      if (turnQueue.waiting.length && !window.confirm(isZh
                        ? '後續訊息可能依賴這一步。仍要略過並繼續送出嗎？'
                        : 'Later messages may depend on this step. Skip it and continue sending?')) return;
                      turnQueue.queue.skip();
                    }}>{isZh ? '略過' : 'Skip'}</button>
                  </div>}
                </div>}
              </>
            ) : null}

            {turnQueue.active && turnQueue.provisional ? (
              <CanvasAgentMessage copy={copy} isZh={isZh} role="assistant" nodes={contextNodes} groups={contextGroups} text={visibleAgentQuote({ role: 'assistant', text: turnQueue.provisional, activity })} note={isZh ? '處理中，尚未儲存' : 'Processing · not saved yet'} />
            ) : null}
            {phase === "applying" ? (
              <CanvasAgentMessage
                copy={copy}
                isZh={isZh}
                role="assistant"
                variant="pending"
                text={copy.applying}
              />
            ) : null}
          </div>

          {showLatest && <button type="button" onClick={latest}
            className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full border border-white/15 bg-[#151a23] px-3 py-1 text-xs shadow-lg">
            ↓ {isZh ? '最新訊息' : 'Latest'}
          </button>}
        </div>}
      </CanvasAgentPins>
          <CanvasAgentQueuedTurns turns={turnQueue.waiting} paused={failed !== null} isZh={isZh} nodes={contextNodes} groups={contextGroups} onRemove={id => turnQueue.queue.remove(id)} />
          <CanvasVideoReviewActions models={models} isZh={isZh} disabled={locked}
            node={selectedIds.length === 1 ? contextNodes.find(node => node.id === selectedIds[0]) : undefined}
            onAsk={text => turnQueue.queue.enqueue({ canvasId, threadId, language, text, askOnly: true, planFirst: false })} />
          {tab === 'assistant' && !collapsed && nodeActivity}
          <CanvasAgentComposer
            key={threadId} nodes={contextNodes} groups={contextGroups}
            insert={tab === 'assistant' && !collapsed && !hidden && !switching && shortcut?.seq !== previousShortcut && shortcut?.target === 'assistant' ? shortcut : null}
            isZh={isZh} copy={copy} busy={busy || hasQueue} clearing={clearing || confirmClear} onSend={send}
            draft={draft} editingFailed={editingFailed} onDirtyChange={setDirty}
            onStop={turnQueue.active && activity && !activity.stopping && !activity.finishedAt ? stop : undefined}
            onDraftAccepted={seq => {
              if (seq !== draft?.seq) return;
              if (failed && draft.failedId === failed.id) {
                setEditingFailed(true);
              }
              setDraft(null);
            }}
            onCancelEdit={() => setEditingFailed(false)}
            context={<CanvasAgentContextChips refs={contextRefs} nodes={contextNodes} groups={contextGroups}
              isZh={isZh} onRemove={onRemoveContext} />}
          />
      </div>
      </div>
    </div>
  );
}
