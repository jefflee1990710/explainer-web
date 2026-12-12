"use client";

import { useLayoutEffect, useRef, type HTMLAttributes } from 'react';
import type { CanvasGroup, CanvasNode } from '@/model/canvas';
import { contextChipLabel } from '@/service/canvas-agent/context-block';
import { adjacentReference, paintReferences, readReferenceText, referenceSelection, setReferenceSelection } from './canvas-reference-editor';

export type CanvasReferenceInsert = { reference:string; seq:number };
type Props = Omit<HTMLAttributes<HTMLDivElement>, 'onChange'> & {
  value:string;
  onValue:(text:string)=>void;
  nodes:readonly CanvasNode[];
  groups:readonly CanvasGroup[];
  insert?:CanvasReferenceInsert|null;
  onOverflow:()=>void;
  disabled?:boolean;
  maxLength?:number;
  rows?:number;
  placeholder?:string;
};

// Non-editable name chips remain atomic while ordinary text uses the browser's IME.
export function CanvasReferenceInput({ value, onValue, nodes, groups, insert, onOverflow, disabled, maxLength, rows = 2, placeholder, className, onKeyDown, ...props }:Props) {
  const field = useRef<HTMLDivElement>(null);
  const inserted = useRef(0);
  const composing = useRef(false);
  const selection = useRef<{start:number;end:number}|null>(null);
  const current = useRef(value);
  const remember = () => {
    if (field.current) selection.current = referenceSelection(field.current) ?? selection.current;
  };
  const paint = (text:string, caret?:{start:number;end:number}) => {
    const root = field.current!;
    paintReferences(root, text, (kind,id) => contextChipLabel({kind,id}, nodes, groups));
    if (caret) setReferenceSelection(root, caret.start, caret.end);
  };
  const commit = (next:string, caret:number) => {
    if (maxLength !== undefined && next.length > maxLength) { onOverflow(); return false; }
    current.current = next;
    paint(next, {start:caret,end:caret});
    selection.current = {start:caret,end:caret};
    onValue(next);
    return true;
  };
  const replace = (text:string) => {
    const root = field.current!;
    const at = referenceSelection(root) ?? selection.current ?? {start:current.current.length,end:current.current.length};
    return commit(current.current.slice(0,at.start) + text + current.current.slice(at.end), at.start + text.length);
  };
  useLayoutEffect(() => {
    if (composing.current) return;
    current.current = value;
    const root = field.current!;
    const at = referenceSelection(root);
    paint(value, at ?? undefined);
    // Repaint metadata changes without making the browser rebuild the editable tree each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, nodes, groups]);
  useLayoutEffect(() => {
    if (!insert || inserted.current === insert.seq || disabled || composing.current) return;
    inserted.current = insert.seq;
    const root = field.current!;
    root.focus();
    const at = selection.current ?? {start:current.current.length,end:current.current.length};
    setReferenceSelection(root,at.start,at.end);
    const before = current.current.slice(0,at.start);
    replace(`${before && !/\s$/.test(before) ? ' ' : ''}${insert.reference} `);
    // Insertion sequences are consumed once, including overflow attempts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insert, disabled]);
  const acceptInput = () => {
    if (disabled || composing.current) return;
    const root = field.current!;
    const text = readReferenceText(root);
    const at = referenceSelection(root);
    if (maxLength !== undefined && text.length > maxLength) { onOverflow(); paint(current.current, selection.current ?? undefined); return; }
    current.current = text;
    paint(text, at ?? undefined);
    selection.current = at;
    onValue(text);
  };
  return <div className={`relative min-w-0 flex-1 rounded-lg bg-white/5 ring-inset focus-within:ring-1 focus-within:ring-[#c6f24b]/60 ${className ?? ''}`}>
    <div {...props} ref={field} role="textbox" aria-multiline="true" aria-disabled={disabled || undefined}
      contentEditable={!disabled} suppressContentEditableWarning tabIndex={disabled ? -1 : 0}
      data-placeholder={placeholder} style={{minHeight:rows*20+16,maxHeight:176}}
      className="box-border w-full overflow-y-auto whitespace-pre-wrap break-words border border-transparent px-2 py-2 text-[13px] leading-5 text-white focus:outline-none aria-disabled:opacity-60 empty:before:pointer-events-none empty:before:text-white/35 empty:before:content-[attr(data-placeholder)]"
      onBlur={remember} onKeyUp={remember} onMouseUp={remember}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={() => { composing.current = false; acceptInput(); }}
      onInput={acceptInput}
      onPaste={event => { event.preventDefault(); if (!disabled) replace(event.clipboardData.getData('text/plain').replace(/\r\n?/g,'\n')); }}
      onCopy={event => {
        const at = referenceSelection(event.currentTarget);
        if (at && at.start !== at.end) { event.preventDefault(); event.clipboardData.setData('text/plain',current.current.slice(at.start,at.end)); }
      }}
      onCut={event => {
        const at = referenceSelection(event.currentTarget);
        if (!disabled && at && at.start !== at.end) { event.preventDefault(); event.clipboardData.setData('text/plain',current.current.slice(at.start,at.end)); commit(current.current.slice(0,at.start)+current.current.slice(at.end),at.start); }
      }}
      onDrop={event => { if (!Array.from(event.dataTransfer.types).includes('Files')) { event.preventDefault(); if (!disabled) replace(event.dataTransfer.getData('text/plain')); } }}
      onKeyDown={event => {
        if (disabled || composing.current || event.nativeEvent.isComposing) return;
        const at = referenceSelection(event.currentTarget);
        if (at && at.start === at.end && (event.key === 'Backspace' || event.key === 'Delete')) {
          const chip = adjacentReference(current.current,at.start,event.key === 'Backspace');
          if (chip) { event.preventDefault(); commit(current.current.slice(0,chip.index)+current.current.slice(chip.index+chip[0].length),chip.index); return; }
        }
        onKeyDown?.(event);
        if (!event.defaultPrevented && event.key === 'Enter') { event.preventDefault(); replace('\n'); }
      }} />
  </div>;
}
