"use client";

import { useEffect, useState, type ReactNode } from 'react';
import { Pin, PinOff } from 'lucide-react';
import type { CanvasAgentMessageDto } from '@/model/canvas-agent';
import { listPinnedCanvasAgentMessagesAction, setCanvasAgentMessagePinnedAction } from '@/presentation/actions/canvas-agent-threads';
import { visibleAgentQuote } from './visible-agent-quote';
import { visibleReferenceText } from './canvas-reference-text';

type Props = {
  canvasId: string;
  threadId: string;
  messages: readonly CanvasAgentMessageDto[];
  isZh: boolean;
  disabled: boolean;
  children: (pin: (message: CanvasAgentMessageDto) => ReactNode) => ReactNode;
};

// The pin query covers older pages. Prefer live content after proposal decisions and undo.
export function mergePinnedMessages(pins: readonly CanvasAgentMessageDto[], messages: Props['messages']) {
  if (!messages.length) return [];
  const latest = new Map(messages.map(message => [message.id, message]));
  return pins.map(pin => latest.get(pin.id) ?? pin);
}

export function CanvasAgentPins({ canvasId, threadId, messages, isZh, disabled, children }: Props) {
  const populated = messages.length > 0;
  const scope = `${canvasId}:${threadId}:${populated}`;
  const [snapshot, setSnapshot] = useState<{ scope: string; rows: CanvasAgentMessageDto[] }>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState('');
  const [retry, setRetry] = useState(0);
  // Discard the previous cache immediately when clearing or switching conversations.
  if (snapshot && snapshot.scope !== scope) setSnapshot(undefined);
  const rows = snapshot?.scope === scope ? snapshot.rows : messages.filter(message => message.pinnedAt);
  const pins = mergePinnedMessages(rows, messages);
  const ids = new Set(pins.map(pin => pin.id));

  useEffect(() => {
    if (!populated) return;
    let active = true;
    listPinnedCanvasAgentMessagesAction(canvasId, threadId).then(result => {
      if (!active) return;
      setSnapshot({ scope, rows: result });
      setFailed('');
    }).catch(() => { if (active) setFailed(scope); });
    return () => { active = false; };
  }, [canvasId, threadId, populated, scope, retry]);

  async function toggle(message: CanvasAgentMessageDto, pinned: boolean) {
    if (disabled || saving) return;
    setSaving(true);
    setFailed('');
    try {
      const { pinnedAt } = await setCanvasAgentMessagePinnedAction(canvasId, threadId, message.id, pinned);
      const other = rows.filter(row => row.id !== message.id);
      setSnapshot({ scope, rows: pinnedAt ? [{ ...message, pinnedAt }, ...other] : other });
    } catch { setFailed(scope); }
    finally { setSaving(false); }
  }

  function pin(message: CanvasAgentMessageDto) {
    const pinned = ids.has(message.id);
    const label = pinned ? (isZh ? '取消置頂訊息' : 'Unpin message') : (isZh ? '置頂訊息' : 'Pin message');
    return <button type="button" aria-label={label} title={label} aria-pressed={pinned}
      disabled={disabled || saving || snapshot?.scope !== scope} onClick={() => void toggle(message, !pinned)}
      className="shrink-0 rounded p-1 hover:bg-white/10 hover:text-white disabled:opacity-40">
      {pinned ? <PinOff className="size-3.5 text-[#c6f24b]" /> : <Pin className="size-3.5" />}
    </button>;
  }

  return <>
    {populated && failed === scope && <p role="alert" className="px-3 py-1 text-xs text-red-300">
      {isZh ? '無法更新置頂訊息。' : 'Could not update pinned messages. '}
      <button type="button" className="underline" onClick={() => setRetry(value => value + 1)}>{isZh ? '重新載入' : 'Reload'}</button>
    </p>}
    {pins.length > 0 && <details className="sticky top-0 z-10 max-h-[30dvh] shrink-0 overflow-y-auto rounded-lg border border-white/10 bg-[#151a23] px-2 text-xs text-white/80">
      <summary className="cursor-pointer truncate py-2 font-medium text-[#c6f24b]">
        <Pin className="mr-1 inline size-3" />{isZh ? '置頂訊息' : 'Pinned messages'} ({pins.length})
        <span className="ml-2 text-white/65">{visibleReferenceText(visibleAgentQuote(pins[0])) || pins[0].documents?.[0]?.name || (isZh ? '圖片' : 'Image')}</span>
      </summary>
      {pins.map(message => <div key={message.id} className="flex items-start gap-2 border-t border-white/10 py-2">
        <div className="min-w-0 flex-1 whitespace-pre-wrap break-words leading-relaxed">
          <span className="mr-1 text-white/50">{message.role === 'user' ? (isZh ? '你' : 'You') : (isZh ? '助理' : 'Assistant')}</span>
          {visibleReferenceText(visibleAgentQuote(message))}
          {message.documents?.map(doc => <div key={doc.url} className="text-white/60">{doc.name}</div>)}
          {message.imageUrls?.map(url => <a key={url} href={url} target="_blank" rel="noreferrer" className="mr-1 inline-block">
            {/* eslint-disable-next-line @next/next/no-img-element -- saved upload from the user's Blob folder */}
            <img src={url} loading="lazy" alt={isZh ? '圖片' : 'Image'} className="size-14 rounded object-cover" />
          </a>)}
        </div>
        {pin(message)}
      </div>)}
    </details>}
    {children(pin)}
  </>;
}
