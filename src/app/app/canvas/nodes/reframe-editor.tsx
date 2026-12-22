'use client';

import { useEffect, useRef, useState } from 'react';
import { CAMERA_LIMITS, reframeRatio, type CameraV1 } from '@/service/canvas/core/depth-reframe';
import { preset } from './reframe-camera';
import { CANVAS_MAX_UPLOAD_BYTES } from '@/service/canvas/core/media-upload-rules';
import { button, ReframeControls } from './reframe-controls';
import { createScene, type ReframeScene } from './reframe-scene';

type Props = {
  originalImage: string;
  depthMap: string;
  derivedFrom?: string;
  initial?: CameraV1;
  isZh: boolean;
  blocked?: boolean;
  sourceDimensions?: { width: number; height: number };
  generationIssue?: string;
  onClose: () => void;
  onApply: (camera: CameraV1) => void;
  onGenerate?: (camera: CameraV1, png: Blob, scene: { originalVersion:string; depthVersion:string; current:() => boolean }) => Promise<void>;
};

async function load(url: string, signal: AbortSignal, derivedFrom?: string) {
  const response = await fetch(url, { signal, cache: 'no-store' });
  if (!response.ok) throw Error('Unreadable image');
  const blob = await response.blob();
  if (blob.size > 32 * 1024 * 1024) throw Error('Image too large');
  // Bind the quote to the bytes actually rendered, even for an external depth map.
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  const version = Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('');
  if (derivedFrom !== undefined && version !== derivedFrom) throw Error('Stale depth');
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image', premultiplyAlpha: 'none' });
  if (signal.aborted || bitmap.width * bitmap.height > 32_000_000) {
    bitmap.close();
    throw Error('Image unavailable');
  }
  return { bitmap, version };
}

function clamp(key: keyof typeof CAMERA_LIMITS, n: number) {
  const [min, max] = CAMERA_LIMITS[key];
  return Math.max(min, Math.min(max, n));
}

export function ReframeEditor({ originalImage, depthMap, derivedFrom, initial, isZh, blocked, sourceDimensions, generationIssue, onClose, onApply, onGenerate }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReframeScene | null>(null);
  const versions = useRef({ originalVersion:'', depthVersion:'' });
  const drag = useRef<{ id: number; x: number; y: number; pan: boolean; moved: boolean; start: CameraV1 } | null>(null);
  // Never replace the scene behind a draft if a collaborator changes the inputs.
  const [sources] = useState({ originalImage, depthMap, derivedFrom });
  const [baseline] = useState(() => initial ?? preset('Original'));
  const [camera, setCamera] = useState(baseline);
  const [size, setSize] = useState('');
  const [dimensions, setDimensions] = useState(sourceDimensions);
  const ratio = dimensions && reframeRatio(dimensions.width, dimensions.height);
  const generationReason = dimensions && !ratio
    ? (isZh ? '原圖比例不在標準畫幅的 1% 容差內；仍可免費匯出或儲存機位。' : 'Source ratio is not within 1% of a standard aspect ratio. Free export and camera saving remain available.')
    : generationIssue ?? (!onGenerate ? (isZh ? '請在卡片選擇相容的圖片模型及解析度後重新開啟。' : 'Choose a compatible image model and resolution on the card, then reopen the editor.') : undefined);
  const [holes, setHoles] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [actionError, setActionError] = useState<'size' | 'unknown' | null>(null);
  const disabled = !size || busy || failed || blocked;
  const title = isZh ? '編輯機位' : 'Edit Camera';

  useEffect(() => {
    const modal = dialog.current!;
    const target = canvas.current!;
    const controller = new AbortController();
    const { signal } = controller;
    modal.showModal();
    function lost() {
      controller.abort();
      scene.current?.dispose();
      scene.current = null;
      setFailed(true);
    }
    function wheel(e: WheelEvent) {
      e.preventDefault();
      if (!scene.current || signal.aborted || target.getAttribute('aria-disabled') === 'true') return;
      setCamera(c => ({ ...c, distance: clamp('distance', c.distance + Math.sign(e.deltaY) * 0.01) }));
    }
    target.addEventListener('webglcontextlost', lost);
    target.addEventListener('wheel', wheel, { passive: false });
    async function open() {
      const { originalImage, depthMap, derivedFrom } = sources;
      if (!originalImage || !depthMap) throw Error('Inputs changed');
      const photo = await load(originalImage, signal, derivedFrom);
      let map: Awaited<ReturnType<typeof load>>;
      try { map = await load(depthMap, signal); }
      catch (error) { photo.bitmap.close(); throw error; }
      // From this point the scene owns both bitmaps, even if construction fails.
      if (signal.aborted) { photo.bitmap.close(); map.bitmap.close(); return; }
      // Display the decoded source, not the possibly downscaled PNG export size.
      setDimensions({ width: photo.bitmap.width, height: photo.bitmap.height });
      const next = createScene(target, photo.bitmap, map.bitmap);
      versions.current = { originalVersion:photo.version, depthVersion:map.version };
      scene.current = next;
      // A created context can still fail on its first draw. Keep actions locked until then.
      next.render(baseline);
      setHoles(next.hasHoles);
      setSize(`${next.width} × ${next.height}`);
    }
    void open().catch(() => { if (!signal.aborted) setFailed(true); });
    return () => {
      controller.abort();
      target.removeEventListener('webglcontextlost', lost);
      target.removeEventListener('wheel', wheel);
      scene.current?.dispose();
      scene.current = null;
      modal.close();
    };
  }, [sources, baseline]);

  useEffect(() => {
    if (!size || failed) return;
    const frame = requestAnimationFrame(() => {
      if (!scene.current) return;
      try {
        scene.current.render(camera);
        setHoles(scene.current.hasHoles);
      } catch { setFailed(true); }
    });
    return () => cancelAnimationFrame(frame);
  }, [camera, size, failed]);

  async function snapshot(generate: boolean) {
    const active = scene.current;
    if (disabled || !active || (generate && (!onGenerate || generationReason || !ratio))) return;
    setBusy(true);
    setActionError(null);
    try {
      const png = await active.exportPng(camera);
      if (active !== scene.current || dialog.current?.dataset.blocked === 'true') return;
      // Reject before saving or uploading; local PNG export has no upload limit.
      if (generate && png.size > CANVAS_MAX_UPLOAD_BYTES) return setActionError('size');
      if (generate) await onGenerate?.(camera, png, { ...versions.current,
        current: () => active === scene.current && dialog.current?.dataset.blocked !== 'true',
      });
      else {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(png);
        link.download = 'reframe.png';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
    } catch { setActionError('unknown'); }
    finally { setBusy(false); }
  }

  return <dialog ref={dialog} data-blocked={blocked} aria-label={title} className="nodrag nopan nowheel m-auto h-[92dvh] w-[96vw] max-w-6xl rounded-2xl border border-white/15 bg-[#10141c] p-4 text-xs text-white shadow-2xl backdrop:bg-black/70"
    onCancel={e => { e.preventDefault(); if (!busy) onClose(); }} onKeyDown={e => e.stopPropagation()}
    onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
    <div className="flex h-full flex-col gap-3">
      <header className="flex items-center justify-between"><h2 className="text-sm font-semibold">{title}</h2>
        <span className="text-white/70">{size ? `PNG · ${size} px` : !failed && (isZh ? '載入中…' : 'Loading…')}</span>
      </header>
      <div className="grid min-h-0 flex-1 grid-rows-[1fr_1fr] gap-3 md:grid-cols-[1fr_18rem] md:grid-rows-1">
        <div className="flex min-h-0 min-w-0 flex-col gap-2">
          <div className="flex min-h-0 flex-1 items-center justify-center rounded-lg bg-black/50">
            <canvas ref={canvas} aria-label={isZh ? '取景預覽' : 'Camera preview'} aria-disabled={!!disabled}
              className="max-h-full max-w-full cursor-grab touch-none select-none active:cursor-grabbing"
              onPointerDown={e => {
                if (disabled || drag.current || e.button !== 0) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, pan: e.shiftKey, start: camera, moved: false };
              }} onPointerMove={e => {
                const d = drag.current;
                if (!d || d.id !== e.pointerId || disabled) return;
                const dx = e.clientX - d.x, dy = e.clientY - d.y;
                if (!d.moved && Math.hypot(dx, dy) < 3) return;
                d.moved = true;
                const c = d.start;
                setCamera(d.pan ? { ...c, truck: clamp('truck', c.truck - dx / 1500), pedestal: clamp('pedestal', c.pedestal + dy / 1500) }
                  : { ...c, orbitX: clamp('orbitX', c.orbitX + dx / 10), orbitY: clamp('orbitY', c.orbitY - dy / 10) });
              }} onLostPointerCapture={() => { drag.current = null; }} onPointerUp={e => {
                const d = drag.current;
                if (!d || d.id !== e.pointerId) return;
                drag.current = null;
                if (disabled || d.moved) return;
                const r = e.currentTarget.getBoundingClientRect();
                const hit = scene.current?.pickPivot((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
                if (hit) setCamera({ ...camera, ...hit });
              }} />
          </div>
          <p className="text-white/70">{isZh ? '拖曳環繞 · Shift 拖曳平移 · 滾輪推拉 · 點選設定支點' : 'Drag to orbit · Shift-drag to pan · Scroll to dolly · Click to set pivot'}</p>
          {holes && <p className="text-amber-300">{isZh ? '部分區域沒有影像，請縮小位移。' : 'Gaps in the view. Reduce motion amplitude.'}</p>}
        </div>
        <fieldset disabled={disabled} className="min-h-0 overflow-y-auto overscroll-contain pr-2">
          <ReframeControls camera={camera} isZh={isZh} onChange={setCamera} />
        </fieldset>
      </div>
      {blocked ? <p role="alert">{isZh ? '節點已變更，請關閉後重新開啟。' : 'Node changed. Close and reopen the editor.'}</p>
        : failed ? <p role="alert" className="text-rose-300">{isZh ? '無法預覽。請檢查圖片讀取權限、深度圖來源、尺寸、灰階及 WebGL，再重新開啟。' : 'Preview unavailable. Check image access, depth source, matching dimensions, grayscale and WebGL, then reopen.'}</p>
        : actionError === 'size' ? <p role="alert">{isZh ? '取景 PNG 超過 15 MiB，未上傳或扣款。請改用較小的原圖及對應深度圖，或直接匯出。' : 'PNG snapshot exceeds 15 MiB. Nothing uploaded or charged. Use a smaller original and matching depth map, or export locally.'}</p>
        : actionError && <p role="alert">{isZh ? '無法確認結果。請查看任務狀態、餘額及輸入是否變更，重新載入後再試。' : 'Could not confirm the result. Check job status, balance and inputs; reload before retrying.'}</p>}
      <p className="text-white/70">{isZh ? '「生成 AI 圖片」會先報價並要求確認；「僅儲存機位」會關閉編輯器，不會生成或扣款。' : 'Generate AI image requests a quote and confirmation. Save camera only closes the editor and does not generate or charge.'}</p>
      {dimensions && <p className="text-white/70">{isZh ? '原圖' : 'Source'}: {dimensions.width} × {dimensions.height} px · {isZh ? 'AI 成品畫幅' : 'AI output'}: {ratio ?? (isZh ? '不支援' : 'Unsupported')} · {isZh ? '原圖及快照不裁切；AI 成品依標準畫幅生成，比例可能略有不同。' : 'Original and snapshot are not cropped; AI output uses the standard ratio and may differ slightly.'}</p>}
      {generationReason && <p role="status" className="text-amber-300">{generationReason}</p>}
      <footer className="flex flex-wrap justify-end gap-2">
        <button type="button" className={`${button} mr-auto`} disabled={busy} onClick={onClose}>{isZh ? '取消' : 'Cancel'}</button>
        <button type="button" className={button} disabled={disabled} onClick={() => void snapshot(false)}>{isZh ? '匯出取景' : 'Export View'}</button>
        <button type="button" className={button} disabled={disabled || !onGenerate || !!generationReason || !ratio} onClick={() => void snapshot(true)}>{isZh ? '生成 AI 圖片' : 'Generate AI image'}</button>
        <button type="button" disabled={disabled} className="rounded-lg bg-[#c6f24b] px-3 py-1.5 font-bold text-[#11141b] disabled:opacity-40" onClick={() => onApply(camera)}>{isZh ? '僅儲存機位' : 'Save camera only'}</button>
      </footer>
    </div>
  </dialog>;
}
