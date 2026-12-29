'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { MessagesSquare } from 'lucide-react';
import type { CanvasChatMessage } from '@/model/canvas-conversation';
import { listCanvasChatAction, sendCanvasChatAction } from '@/presentation/actions/canvas-conversation';
import { CANVAS_CHAT_EVENT } from '@/service/canvas/core/realtime';

import { CanvasReviewPanel } from '../canvas-review-panel';
import { CanvasReferenceText } from './canvas-reference-text';
import { ChatComposer } from './chat-composer';
import type { CanvasGroup, CanvasNode } from '@/model/canvas';

export function CanvasConversationPanel({
  canvasId,
  active,
  isZh,
  insert,
  nodes,
  groups,
}: {
  canvasId: string;
  active: boolean;
  isZh: boolean;
  nodes: readonly CanvasNode[];
  groups: readonly CanvasGroup[];
  insert?: { reference: string; seq: number } | null;
}) {
  const [rows, setRows] = useState<CanvasChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [older, setOlder] = useState(false);
  const [error, setError] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const bottom = useRef(true);
  const lock = useRef(false);
  const merge = useCallback(
    (page: CanvasChatMessage[]) =>
      setRows((prev) => {
        const all = new Map(prev.map((m) => [m.id, m]));
        for (const m of page) all.set(m.id, m);
        return [...all.values()].sort((a, b) => a.id.localeCompare(b.id));
      }),
    [],
  );
  useEffect(() => {
    if (!active) return;
    let alive = true,
      busy = false,
      pending = false,
      first = true;
    const refresh = async () => {
      if (busy) {
        pending = true;
        return;
      }
      busy = true;
      try {
        const page = await listCanvasChatAction(canvasId);
        if (alive) {
          merge(page);
          if (first && page.length === 50) setOlder(true);
          first = false;
          setError('');
        }
      } catch {
        if (alive) {
          setRows([]);
          setError(isZh ? '無法讀取協作對話。' : 'Unable to read this conversation.');
        }
      } finally {
        busy = false;
        if (alive) {
          setLoading(false);
          if (pending) {
            pending = false;
            void refresh();
          }
        }
      }
    };
    const notice = (e: Event) => {
      if ((e as CustomEvent).detail === canvasId) void refresh();
    };
    const catchUp = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    void refresh();
    window.addEventListener(CANVAS_CHAT_EVENT, notice);
    document.addEventListener('visibilitychange', catchUp);
    const fallback = window.setInterval(catchUp, 15000);
    return () => {
      alive = false;
      clearInterval(fallback);
      window.removeEventListener(CANVAS_CHAT_EVENT, notice);
      document.removeEventListener('visibilitychange', catchUp);
    };
  }, [canvasId, active, isZh, merge]);
  useEffect(() => {
    if (active && bottom.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [rows, active]);
  async function send() {
    if (lock.current || !draft.trim()) return;
    setError('');
    lock.current = true;
    setSending(true);
    try {
      await sendCanvasChatAction(canvasId, draft);
      setDraft('');
      bottom.current = true;
      window.dispatchEvent(new CustomEvent(CANVAS_CHAT_EVENT, { detail: canvasId }));
    } catch {
      setError(isZh ? '訊息未送出，請再試一次。' : 'Message not sent. Please try again.');
    } finally {
      lock.current = false;
      setSending(false);
    }
  }
  return (
    <section
      hidden={!active}
      className={active ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}
      aria-label={isZh ? '協作對話' : 'Collab Conversation'}
    >
      {active && <CanvasReviewPanel key={canvasId} canvasId={canvasId} isZh={isZh} />}
      <div
        ref={list}
        role="log"
        aria-label={isZh ? '訊息' : 'Messages'}
        className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-5"
        onScroll={(e) => {
          const el = e.currentTarget;
          bottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {older && rows.length > 0 && (
          <button
            className="text-xs text-[#c6f24b]"
            onClick={async () => {
              try {
                const page = await listCanvasChatAction(canvasId, rows[0].id);
                bottom.current = false;
                merge(page);
                setOlder(page.length === 50);
              } catch {
                setError(isZh ? '無法載入較早訊息。' : 'Unable to load older messages.');
              }
            }}
          >
            {isZh ? '載入較早訊息' : 'Load older messages'}
          </button>
        )}
        {!rows.length && !error && (
          <div className="grid h-full place-content-center justify-items-center gap-3 text-center text-sm text-white/65">
            <MessagesSquare aria-hidden className="size-12 rounded-2xl bg-[#c6f24b]/10 p-3 text-[#c6f24b]" />
            {loading
              ? isZh
                ? '載入中…'
                : 'Loading…'
              : isZh
                ? '開始討論，用 @ 引用畫布節點。'
                : 'Start a conversation. Use @ to reference a node.'}
          </div>
        )}
        {rows.map((m, index) => {
          const date = new Date(m.createdAt);
          const locale = isZh ? 'zh-Hant' : 'en';
          const newDay = !index || date.toDateString() !== new Date(rows[index - 1].createdAt).toDateString();
          return (
            <div key={m.id}>
              {newDay && (
                <div className="mb-4 flex items-center gap-3 text-[11px] text-white/60 before:h-px before:flex-1 before:bg-white/10 after:h-px after:flex-1 after:bg-white/10">
                  {date.toLocaleDateString(locale, { dateStyle: 'medium' })}
                </div>
              )}
              <article className={`flex items-start gap-2 text-sm ${m.mine ? 'flex-row-reverse' : ''}`}>
                <span className="relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-white/10 text-xs ring-1 ring-white/15">
                  {Array.from(m.name)[0]}
                  {m.avatarUrl && (
                    <Image
                      width={32}
                      height={32}
                      unoptimized
                      src={m.avatarUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 size-full object-cover"
                      onError={(e) => {
                        e.currentTarget.hidden = true;
                      }}
                    />
                  )}
                </span>
                <div className={`flex min-w-0 max-w-[80%] flex-col gap-1 ${m.mine ? 'items-end' : 'items-start'}`}>
                  <div className="flex max-w-full items-baseline gap-2">
                    <strong className="truncate text-xs">{m.mine ? (isZh ? '你' : 'You') : m.name}</strong>
                    <time
                      dateTime={m.createdAt}
                      title={date.toLocaleString(locale)}
                      className="shrink-0 text-[11px] text-white/60"
                    >
                      {date.toLocaleTimeString(locale, { timeStyle: 'short' })}
                    </time>
                  </div>
                  <p
                    dir="auto"
                    className={`max-w-full rounded-2xl px-3 py-2 leading-6 whitespace-pre-wrap [overflow-wrap:anywhere] ring-1 ring-inset ${m.mine ? 'rounded-tr-sm bg-[#c6f24b]/10 ring-[#c6f24b]/20' : 'rounded-tl-sm bg-white/5 ring-white/10'}`}
                  >
                    <CanvasReferenceText text={m.text} nodes={nodes} groups={groups} />
                  </p>
                </div>
              </article>
            </div>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="px-3 text-xs text-red-300">
          {error}
        </p>
      )}
      <ChatComposer
        active={active}
        nodes={nodes}
        groups={groups}
        insert={active ? insert : null}
        isZh={isZh}
        sending={sending}
        send={send}
        onOverflow={() => setError(isZh ? '草稿空間不足，無法加入節點。' : 'Not enough space to add the node.')}
        value={draft}
        onValue={setDraft}
      />
    </section>
  );
}
