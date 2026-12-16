'use client';

import { useLayoutEffect, useRef, useState, useId, type HTMLAttributes } from 'react';
import type { CanvasGroup, CanvasNode } from '@/model/canvas';
import { contextChipLabel } from '@/service/canvas-agent/context-block';
import {
  adjacentReference,
  paintReferences,
  readReferenceText,
  referenceSelection,
  setReferenceSelection,
} from './canvas-reference-editor';

export type CanvasReferenceInsert = { reference: string; seq: number };
type Props = Omit<HTMLAttributes<HTMLDivElement>, 'onChange'> & {
  value: string;
  onValue: (text: string) => void;
  nodes: readonly CanvasNode[];
  groups: readonly CanvasGroup[];
  insert?: CanvasReferenceInsert | null;
  onOverflow: () => void;
  disabled?: boolean;
  maxLength?: number;
  rows?: number;
  placeholder?: string;
  mentionLabel?: string;
  mentionSeq?: number;
  focusSeq?: number;
  integrated?: boolean;
};

// Non-editable name chips remain atomic while ordinary text uses the browser's IME.
export function CanvasReferenceInput({
  value,
  onValue,
  nodes,
  groups,
  insert,
  onOverflow,
  disabled,
  maxLength,
  rows = 2,
  placeholder,
  className,
  onKeyDown,
  mentionLabel,
  mentionSeq,
  focusSeq,
  integrated,
  ...props
}: Props) {
  const field = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [mention, setMention] = useState<{ start: number; end: number; query: string; index: number } | null>(
    null,
  );
  const options =
    mention && !disabled
      ? nodes.flatMap((node) => {
          const label = contextChipLabel({ kind: 'node', id: node.id }, [node], []);
          const kind = node.data.mediaKind ?? node.data.outputKind ?? node.type;
          return `${label} ${kind} ${node.id}`.toLowerCase().includes(mention.query)
            ? [{ id: node.id, label, kind }]
            : [];
        })
      : [];
  const active = Math.min(mention?.index ?? 0, options.length - 1);
  const inserted = useRef(0);
  const composing = useRef(false);
  const selection = useRef<{ start: number; end: number } | null>(null);
  const current = useRef(value);
  const remember = () => {
    if (field.current) selection.current = referenceSelection(field.current) ?? selection.current;
  };
  const paint = (text: string, caret?: { start: number; end: number }) => {
    const root = field.current!;
    paintReferences(root, text, (kind, id) => contextChipLabel({ kind, id }, nodes, groups));
    if (caret) setReferenceSelection(root, caret.start, caret.end);
  };
  const commit = (next: string, caret: number) => {
    if (maxLength !== undefined && next.length > maxLength) {
      onOverflow();
      return false;
    }
    setMention(null);
    current.current = next;
    paint(next, { start: caret, end: caret });
    selection.current = { start: caret, end: caret };
    onValue(next);
    return true;
  };
  const replace = (text: string) => {
    const root = field.current!;
    const at = referenceSelection(root) ??
      selection.current ?? { start: current.current.length, end: current.current.length };
    return commit(
      current.current.slice(0, at.start) + text + current.current.slice(at.end),
      at.start + text.length,
    );
  };
  useLayoutEffect(() => {
    if (composing.current) return;
    current.current = value;
    const root = field.current!;
    const at = referenceSelection(root);
    paint(value, at ?? undefined);
    if (!value) selection.current = null;
    // Repaint metadata changes without making the browser rebuild the editable tree each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, nodes, groups]);
  useLayoutEffect(() => {
    if (!insert || inserted.current === insert.seq || disabled || composing.current) return;
    inserted.current = insert.seq;
    const root = field.current!;
    root.focus();
    const at = selection.current ?? { start: current.current.length, end: current.current.length };
    setReferenceSelection(root, at.start, at.end);
    const before = current.current.slice(0, at.start);
    replace(`${before && !/\s$/.test(before) ? ' ' : ''}${insert.reference} `);
    // Insertion sequences are consumed once, including overflow attempts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insert, disabled]);
  // The toolbar opens the same picker without writing an @ into the draft.
  useLayoutEffect(() => {
    if (!mentionSeq || composing.current) return;
    const at = selection.current ?? { start: current.current.length, end: current.current.length };
    field.current!.focus();
    setReferenceSelection(field.current!, at.start, at.end);
    setMention({ ...at, query: '', index: 0 });
  }, [mentionSeq]);
  useLayoutEffect(() => {
    if (focusSeq == null) return;
    field.current!.focus();
    setReferenceSelection(field.current!, current.current.length);
    remember();
  }, [focusSeq]);
  useLayoutEffect(() => {
    if (active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, listId]);
  const pick = (id: string) => {
    if (!mention || disabled || composing.current) return;
    const before = current.current.slice(0, mention.start);
    const prefix = `${before}${before && !/\s$/.test(before) ? ' ' : ''}[node:${id}] `;
    commit(prefix + current.current.slice(mention.end), prefix.length);
  };
  const acceptInput = () => {
    if (disabled || composing.current) return;
    const root = field.current!;
    const text = readReferenceText(root);
    const at = referenceSelection(root);
    if (maxLength !== undefined && text.length > maxLength) {
      onOverflow();
      paint(current.current, selection.current ?? undefined);
      return;
    }
    current.current = text;
    paint(text, at ?? undefined);
    selection.current = at;
    if (mentionLabel) {
      const match =
        at && at.start === at.end && text.slice(0, at.start).match(/(?:^|[\s\u3400-\u9fff])@([^\s@]*)$/);
      setMention(
        match && at
          ? { start: at.start - match[1].length - 1, end: at.start, query: match[1].toLowerCase(), index: 0 }
          : null,
      );
    }
    onValue(text);
  };
  return (
    <div
      className={`relative min-w-0 flex-1 rounded-lg ${integrated ? '' : 'bg-white/5 ring-inset focus-within:ring-1 focus-within:ring-[#c6f24b]/60'} ${className ?? ''}`}
    >
      {options.length > 0 && (
        <div
          id={listId}
          role="listbox"
          aria-label={mentionLabel}
          className="absolute inset-x-0 bottom-full z-20 max-h-44 overflow-y-auto rounded-xl border border-white/10 bg-[#191d26] p-1 shadow-xl"
        >
          {options.map(({ id, label, kind }, index) => (
            <button
              key={id}
              type="button"
              role="option"
              tabIndex={-1}
              title={id}
              id={`${listId}-${index}`}
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => pick(id)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-white/90 hover:bg-white/10 aria-selected:bg-[#c6f24b]/10"
            >
              <span className="truncate">{label}</span>
              <span className="ml-auto text-white/50">{kind}</span>
              <span className="max-w-20 truncate text-white/40">{id}</span>
            </button>
          ))}
        </div>
      )}
      <div
        {...props}
        aria-controls={options.length ? listId : undefined}
        aria-activedescendant={options.length ? `${listId}-${active}` : undefined}
        ref={field}
        role="textbox"
        aria-multiline="true"
        aria-disabled={disabled || undefined}
        contentEditable={!disabled}
        suppressContentEditableWarning
        tabIndex={disabled ? -1 : 0}
        data-placeholder={placeholder}
        style={{ minHeight: rows * 20 + 18, maxHeight: 178 }}
        className="box-border w-full overflow-y-auto whitespace-pre-wrap break-words border border-transparent px-2 py-2 text-[13px] leading-5 text-white focus:outline-none aria-disabled:opacity-60 empty:before:pointer-events-none empty:before:text-white/35 empty:before:content-[attr(data-placeholder)]"
        onBlur={() => {
          remember();
          setMention(null);
        }}
        onKeyUp={remember}
        onMouseUp={() => {
          remember();
          setMention(null);
        }}
        onCompositionStart={() => {
          composing.current = true;
          setMention(null);
        }}
        onCompositionEnd={() => {
          composing.current = false;
          acceptInput();
        }}
        onInput={acceptInput}
        onPaste={(event) => {
          event.preventDefault();
          if (!disabled) replace(event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n'));
        }}
        onCopy={(event) => {
          const at = referenceSelection(event.currentTarget);
          if (at && at.start !== at.end) {
            event.preventDefault();
            event.clipboardData.setData('text/plain', current.current.slice(at.start, at.end));
          }
        }}
        onCut={(event) => {
          const at = referenceSelection(event.currentTarget);
          if (!disabled && at && at.start !== at.end) {
            event.preventDefault();
            event.clipboardData.setData('text/plain', current.current.slice(at.start, at.end));
            commit(current.current.slice(0, at.start) + current.current.slice(at.end), at.start);
          }
        }}
        onDrop={(event) => {
          if (!Array.from(event.dataTransfer.types).includes('Files')) {
            event.preventDefault();
            if (!disabled) replace(event.dataTransfer.getData('text/plain'));
          }
        }}
        onKeyDown={(event) => {
          if (disabled || composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
            return;
          if (mention) {
            if (options.length && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
              event.preventDefault();
              setMention({
                ...mention,
                index: (active + (event.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length,
              });
              return;
            }
            if (options.length && event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              pick(options[active].id);
              return;
            }
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setMention(null);
              return;
            }
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) setMention(null);
          }
          const at = referenceSelection(event.currentTarget);
          if (at && at.start === at.end && (event.key === 'Backspace' || event.key === 'Delete')) {
            const chip = adjacentReference(current.current, at.start, event.key === 'Backspace');
            if (chip) {
              event.preventDefault();
              commit(
                current.current.slice(0, chip.index) + current.current.slice(chip.index + chip[0].length),
                chip.index,
              );
              return;
            }
          }
          onKeyDown?.(event);
          if (!event.defaultPrevented && event.key === 'Enter') {
            event.preventDefault();
            replace('\n');
          }
        }}
      />
    </div>
  );
}
