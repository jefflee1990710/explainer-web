"use client";

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { boardSize, editHistory, paint, replay, saveSketch, type History, type Stroke } from './sketch-board-core';
import type { SketchBoardProps } from './sketch-board';

type Props = SketchBoardProps & {
  initial?: History;
  onDraft: (next: History) => void;
  onClose: () => void;
};
const button = 'rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 hover:bg-white/15 disabled:opacity-40 aria-pressed:border-[#c6f24b] aria-pressed:text-[#c6f24b]';

export function SketchBoardEditor({ value, onChange, aspectRatio, isZh, initial, onDraft, onClose }: Props) {
  const { width, height } = boardSize(aspectRatio);
  const dialog = useRef<HTMLDialogElement>(null);
  const paper = useRef<HTMLCanvasElement>(null);
  const base = useRef<HTMLImageElement | null>(null);
  const active = useRef<{ id: number; stroke: Stroke } | null>(null);
  const [history, setHistory] = useState<History>(initial ?? { past: [], future: [] });
  const [original] = useState(history.past);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [color, setColor] = useState('#141414');
  const [size, setSize] = useState(8);
  const [eraser, setEraser] = useState(false);
  const title = isZh ? '編輯草圖' : 'Edit sketch';

  useEffect(() => {
    const canvas = paper.current!;
    dialog.current!.showModal();
    const image = value ? new Image() : null;
    let disposed = false;
    async function restore() {
      if (image) {
        image.crossOrigin = 'anonymous';
        image.src = value;
        await image.decode();
      }
      if (disposed) return;
      base.current = image;
      replay(canvas, image, original);
      setReady(true);
    }
    restore().catch(() => {
      if (!disposed) setError(isZh ? '無法載入草圖，請關閉後再試。' : 'Could not load sketch. Close and reopen to retry.');
    });
    return () => { disposed = true; };
  }, [value, original, isZh]);

  function edit(action: Stroke | 'undo' | 'redo' | 'clear') {
    if (!ready || saving || active.current) return;
    const next = editHistory(history, action);
    if (typeof action === 'string') replay(paper.current!, base.current, next.past);
    setHistory(next);
    onDraft(next);
    setError('');
  }

  function draw(event: PointerEvent<HTMLCanvasElement>) {
    const pending = active.current;
    if (!pending || pending.id !== event.pointerId) return;
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const { stroke } = pending;
    stroke.points.push({ x: (event.clientX - rect.left) * width / rect.width, y: (event.clientY - rect.top) * height / rect.height });
    paint(canvas.getContext('2d')!, stroke, stroke.points.length - 1);
  }

  function finish(event: PointerEvent<HTMLCanvasElement>) {
    const pending = active.current;
    if (!pending || pending.id !== event.pointerId) return;
    active.current = null;
    edit(pending.stroke);
  }

  async function save() {
    if (!ready || saving || active.current) return;
    setSaving(true);
    setError('');
    const canvas = paper.current!;
    try {
      const url = await saveSketch(canvas, async file => {
        const { uploadCanvasMediaFile } = await import('../workspace/upload-canvas-media');
        return uploadCanvasMediaFile(file);
      });
      if (paper.current === canvas) onChange(url);
    } catch (err) {
      setError((isZh ? '儲存失敗。' : 'Save failed. ') + (err instanceof Error ? err.message : ''));
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} aria-label={title} className="nodrag nopan nowheel m-auto w-fit max-w-[96vw] rounded-2xl border border-white/15 bg-[#10141c] p-4 text-xs text-white shadow-2xl backdrop:bg-black/70"
      onCancel={e => { e.preventDefault(); if (!saving) onClose(); }}
      onKeyDown={e => {
        e.stopPropagation();
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          edit(e.shiftKey ? 'redo' : 'undo');
        }
      }}>
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      <fieldset disabled={!ready || saving} className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" className={button} aria-pressed={!eraser} onClick={() => setEraser(false)}>{isZh ? '畫筆' : 'Brush'}</button>
        <input type="color" aria-label={isZh ? '顏色' : 'Color'} value={color} onChange={e => { setColor(e.target.value); setEraser(false); }} className="h-8 w-9" />
        <label className="flex items-center gap-2">{isZh ? '粗細' : 'Size'}
          <input type="range" className="w-24 accent-[#c6f24b]" min={1} max={96} value={size} onChange={e => setSize(e.target.valueAsNumber)} />{size}px
        </label>
        <button type="button" className={button} aria-pressed={eraser} onClick={() => setEraser(true)}>{isZh ? '橡皮擦' : 'Eraser'}</button>
        <button type="button" className={button} disabled={!history.past.length} onClick={() => edit('undo')}>{isZh ? '復原' : 'Undo'}</button>
        <button type="button" className={button} disabled={!history.future.length} onClick={() => edit('redo')}>{isZh ? '重做' : 'Redo'}</button>
        <button type="button" className={button} onClick={() => edit('clear')}>{isZh ? '清空' : 'Clear'}</button>
      </fieldset>
      <canvas ref={paper} width={width} height={height} aria-label={title}
        className="mx-auto block h-auto max-w-full touch-none select-none bg-white"
        style={{ width: `min(88vw, ${70 * width / height}dvh)`, cursor: ready && !saving ? 'crosshair' : 'wait' }}
        onPointerDown={e => {
          if (!ready || saving || active.current || e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          active.current = { id: e.pointerId, stroke: { points: [], size, color: eraser ? '#ffffff' : color } };
          draw(e);
        }}
        onPointerMove={draw} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish} />
      {error && <p role="alert" className="mt-2 text-red-300">{error}</p>}
      <div className="mt-3 flex items-center justify-end gap-2">
        <span className="mr-auto text-white/60">{!ready && !error ? (isZh ? '載入中…' : 'Loading…') : history.past.length ? (isZh ? '草稿只保留至離開頁面。' : 'Draft kept until you leave this page.') : null}</span>
        <button type="button" disabled={saving} className={button} onClick={onClose}>{isZh ? '關閉' : 'Close'}</button>
        <button type="button" disabled={!ready || saving || !history.past.length} onClick={save} className="rounded-lg bg-[#c6f24b] px-3 py-1.5 font-bold text-[#11141b] disabled:opacity-40">
          {saving ? (isZh ? '儲存中…' : 'Saving…') : (isZh ? '儲存' : 'Save')}
        </button>
      </div>
    </dialog>
  );
}
