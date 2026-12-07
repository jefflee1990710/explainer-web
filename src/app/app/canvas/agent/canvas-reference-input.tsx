"use client";

import { useEffect, useRef, type TextareaHTMLAttributes } from "react";

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string;
  onValue: (text: string) => void;
  insert?: { reference: string; seq: number } | null;
  onOverflow: () => void;
};

// A mirrored background highlights references while the native textarea handles editing and IME.
export function CanvasReferenceInput({ value, onValue, insert, onOverflow, className, ...props }: Props) {
  const field = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const inserted = useRef(0);
  useEffect(() => {
    if (!insert || insert.seq === inserted.current || props.disabled) return;
    inserted.current = insert.seq;
    const next = `${value}${value && !/\s$/.test(value) ? " " : ""}${insert.reference} `;
    if (props.maxLength !== undefined && next.length > props.maxLength) { onOverflow(); return; }
    onValue(next);
    const input = field.current;
    input?.focus();
    const frame = requestAnimationFrame(() => input?.setSelectionRange(next.length, next.length));
    return () => cancelAnimationFrame(frame);
  }, [insert, value, onValue, onOverflow, props.maxLength, props.disabled]);

  const layout = "box-border w-full whitespace-pre-wrap break-words border border-transparent px-2 py-2 text-[13px] leading-5";
  return <div className={`relative min-w-0 flex-1 overflow-hidden rounded-lg bg-white/5 ring-inset focus-within:ring-1 focus-within:ring-[#c6f24b]/60 ${className ?? ""}`}>
    <div ref={mirror} aria-hidden="true" className={`pointer-events-none absolute inset-0 overflow-y-auto text-transparent ${layout}`}>
      {value.split(/(\[(?:node|group):[^\]\r\n]+\])/g).map((part, index) => index % 2
        ? <span key={index} className="rounded bg-cyan-400/30">{part}</span> : part)}{"\u200b"}
    </div>
    <textarea {...props} ref={field} value={value} onChange={e => onValue(e.currentTarget.value)}
      onScroll={e => { if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop; }}
      className={`relative block resize-none overflow-y-auto bg-transparent text-white placeholder:text-white/35 focus:outline-none disabled:opacity-60 ${layout}`} />
  </div>;
}
