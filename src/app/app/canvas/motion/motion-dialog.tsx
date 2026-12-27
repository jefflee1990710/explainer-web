'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { recordOutputDownload } from '../download-canvas-file';
import { motionSvg } from '@/service/canvas/core/motion/scene';
import { button } from '../nodes/reframe-controls';
import { validated, type Layer, type Scene } from './motion-draft';
import { MotionInspector } from './motion-inspector';
import { MotionTimeline } from './motion-timeline';

type Props = {
  initial: Scene; duration: number; isZh: boolean; underlay?: string;
  onClose: () => void; onSave: (scene: Scene) => void;
};

function download(content: string, type: string, filename: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = filename;
  link.click();
  if (type === 'image/svg+xml') recordOutputDownload();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function MotionDialog({ initial, duration, isZh, underlay, onClose, onSave }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [scene, setScene] = useState(initial);
  const [index, select] = useState(0);
  const [time, setTime] = useState(0);
  const [start, setStart] = useState<number | null>(null);
  // Key times use seconds. Keep outlying keys reachable after a duration change.
  const [end] = useState(() => Math.max(duration, 0.1, ...initial.elements.map(layer =>
    Math.max(0, ...(layer.keyframes ?? []).map(key => key.time)))));
  const valid = useMemo(() => validated(scene), [scene]);
  const svg = valid && motionSvg(valid, time);
  const title = isZh ? '編輯動態圖形' : 'Edit motion';

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  useEffect(() => {
    if (start === null) return;
    let id: number;
    const tick = (now: number) => {
      const next = Math.max(0, (now - start) / 1000);
      setTime(Math.min(Math.round(next * 100) / 100, end));
      if (next >= end) setStart(null);
      else id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [end, start]);

  function update(layer: Layer) {
    setScene({ ...scene, elements: scene.elements.map((item, i) => i === index ? layer : item) });
  }

  return <dialog ref={dialog} aria-label={title} onCancel={onClose}
    onKeyDown={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()}
    onClick={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}
    className="nodrag nopan nowheel fixed inset-0 m-auto max-h-[94dvh] w-[1080px] max-w-[95vw] overflow-auto rounded-2xl border border-white/15 bg-[#10141c] p-5 text-xs text-white shadow-2xl backdrop:bg-black/70">
    <header className="mb-4 flex flex-wrap items-center gap-2">
      <h2 className="mr-auto text-sm font-semibold">{title} · {scene.width} × {scene.height}</h2>
      <button type="button" className={button} disabled={!svg}
        onClick={() => svg && download(svg, 'image/svg+xml', 'motion.svg')}>{isZh ? '下載目前影格 SVG' : 'Download frame SVG'}</button>
      <button type="button" className={button} disabled={!valid}
        onClick={() => valid && download(JSON.stringify(valid, null, 2), 'application/json', 'motion.json')}>{isZh ? '下載原始 JSON' : 'Download source JSON'}</button>
    </header>
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0 space-y-4">
        <div className="grid h-[40dvh] place-items-center rounded-xl bg-[#07090d] [container-type:size] md:h-[48dvh]">
          <div className="relative" style={{ aspectRatio: `${scene.width}/${scene.height}`, width: `min(100cqw, ${100 * scene.width / scene.height}cqh)` }}>
          {underlay && /^https:\/\//i.test(underlay) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={underlay} alt="" className="absolute inset-0 size-full object-contain" draggable={false} />
          )}
          {svg ? (
            // Keep SVG in an image context; never inject scene content into the DOM.
            // eslint-disable-next-line @next/next/no-img-element
            <img alt={isZh ? '動態圖形預覽' : 'Motion preview'} className="absolute inset-0 size-full object-contain" draggable={false}
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} />
          ) : <p role="alert" className="p-4 text-red-300">{isZh ? '場景無效，請檢查圖層及關鍵影格。' : 'Invalid scene. Check the layers and keyframes.'}</p>}
          </div>
        </div>
        {scene.elements[index] && <MotionTimeline layer={scene.elements[index]} end={end} time={time} isZh={isZh} update={update} playing={start !== null}
          seek={next => { setStart(null); setTime(next); }}
          play={() => setStart(start === null ? performance.now() - (time >= end ? 0 : time) * 1000 : null)} />}
      </div>
      <aside className="min-w-0 md:max-h-[70dvh] md:overflow-y-auto md:pr-2">
        <MotionInspector scene={scene} index={index} select={select} change={setScene} update={update} isZh={isZh} />
      </aside>
    </div>
    <footer className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-4">
      <p className="mr-auto text-white/65">{isZh ? '儲存只會更新草稿。按「執行」才會使用點數渲染。' : 'Save updates the draft. Run uses credits to render.'}</p>
      <button type="button" className={button} onClick={onClose}>{isZh ? '取消' : 'Cancel'}</button>
      <button type="button" disabled={!valid} className="rounded-lg bg-[#c6f24b] px-3 py-1.5 font-bold text-[#11141b] disabled:opacity-40"
        onClick={() => valid && onSave(valid)}>{isZh ? '儲存場景' : 'Save scene'}</button>
    </footer>
  </dialog>;
}
