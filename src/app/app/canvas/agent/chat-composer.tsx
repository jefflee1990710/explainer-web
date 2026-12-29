'use client';

import { useState, type ComponentProps } from 'react';
import { ArrowUp, AtSign, LoaderCircle } from 'lucide-react';
import { CANVAS_CHAT_LIMIT } from '@/model/canvas-conversation';
import { CanvasReferenceInput } from './canvas-reference-input';

type Props = Pick<
  ComponentProps<typeof CanvasReferenceInput>,
  'value' | 'onValue' | 'insert' | 'nodes' | 'groups' | 'onOverflow'
> & {
  active?: boolean;
  sending: boolean;
  isZh: boolean;
  send: () => void;
};

export function ChatComposer({ active = true, sending, isZh, send, ...input }: Props) {
  const [mentionSeq, mention] = useState(0);
  const disabled = !active || sending || !input.value.trim();
  const label = isZh ? '引用畫布節點' : 'Reference a node';
  return (
    <form
      className="m-3 rounded-2xl border border-white/15 bg-[#191d26] p-1.5 shadow-lg focus-within:border-[#c6f24b]/60 focus-within:ring-2 focus-within:ring-[#c6f24b]/10"
      onSubmit={(event) => {
        event.preventDefault();
        if (!disabled) send();
      }}
    >
      <CanvasReferenceInput
        {...input}
        integrated
        mentionSeq={mentionSeq}
        maxLength={CANVAS_CHAT_LIMIT}
        disabled={sending}
        aria-label={isZh ? '協作訊息' : 'Collaboration message'}
        placeholder={isZh ? '傳訊息給畫布成員…' : 'Message canvas members…'}
        onKeyDown={(event) => {
          // The reference editor consumes IME confirmation and picker selection first.
          if (event.key !== 'Enter' || event.shiftKey) return;
          event.preventDefault();
          if (!event.repeat && !disabled) send();
        }}
      />
      <div className="flex items-center gap-2">
        <button
          type="button"
          title={label}
          aria-label={label}
          disabled={sending || !(input.nodes.length || input.groups.length)}
          onClick={() => mention((n) => n + 1)}
          className="grid size-9 cursor-pointer place-items-center rounded-full text-white/75 hover:bg-white/10 focus-visible:ring-2 disabled:opacity-40"
        >
          <AtSign size={17} />
        </button>
        <span className="flex-1 text-[11px] text-white/60">
          {isZh ? 'Enter 送出 · Shift+Enter 換行' : 'Enter to send · Shift+Enter for newline'}
        </span>
        {active && (
          <button
            type="submit"
            disabled={disabled}
            className="flex min-h-9 cursor-pointer items-center gap-1 rounded-full bg-[#c6f24b] px-3 text-xs font-semibold text-black hover:brightness-110 focus-visible:ring-2 focus-visible:ring-white disabled:cursor-default disabled:bg-white/10 disabled:text-white/55"
          >
            {sending ? <LoaderCircle className="motion-safe:animate-spin" size={15} /> : <ArrowUp size={15} />}
            {isZh ? '送出' : 'Send'}
          </button>
        )}
      </div>
    </form>
  );
}
