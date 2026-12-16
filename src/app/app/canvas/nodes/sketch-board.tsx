"use client";

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Pencil } from 'lucide-react';
import { type History } from './sketch-board-core';
import { SketchBoardEditor } from './sketch-board-editor';

export type SketchBoardProps = {
  value: string;
  onChange: (url: string) => void;
  isZh: boolean;
  aspectRatio: string;
  disabled?: boolean;
};

export function SketchBoard(props: SketchBoardProps) {
  const { value, isZh, aspectRatio, disabled, onChange } = props;
  const [open, setOpen] = useState(false);
  // Keep unsaved work per mounted board, including boards without a saved URL.
  const source = JSON.stringify([value, aspectRatio]);
  const [draft, setDraft] = useState<{ source: string; history: History } | null>(null);
  const history = draft?.source === source ? draft.history : undefined;
  const label = history?.past.length ? (isZh ? '繼續草稿' : 'Resume draft')
    : value ? (isZh ? '編輯草圖' : 'Edit sketch') : (isZh ? '繪製草圖' : 'Draw sketch');

  return (
    <div className="nodrag nopan nowheel" onPointerDown={e => e.stopPropagation()}
      onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}
      onDoubleClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
      <button type="button" disabled={disabled} onClick={() => setOpen(true)}
        className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed border-white/20 bg-white/5 p-2 text-xs text-white/80 hover:border-[#c6f24b]/60 disabled:opacity-50">
        {/* eslint-disable-next-line @next/next/no-img-element -- public canvas upload */}
        {value && <img alt="" draggable={false} src={value} className="max-h-44 w-full rounded bg-white object-contain" />}
        <span className="flex items-center gap-2 py-1"><Pencil size={14} />{label}</span>
      </button>
      {open && !disabled && createPortal(
        <SketchBoardEditor key={source} {...props} initial={history}
          onDraft={next => setDraft({ source, history: next })}
          onClose={() => setOpen(false)}
          onChange={url => { onChange(url); setDraft(null); setOpen(false); }} />,
        document.body,
      )}
    </div>
  );
}
