import { useRef, type CSSProperties, type ReactNode } from 'react';
import type { CanvasSequence, Region, SequenceClip, SequenceLayer } from '@/model/canvas-sequence';
import { coversFrame } from '@/service/canvas/core/sequence/variants';
import { rect } from '@/service/canvas/core/sequence/layout';
import { patchClip, patchLayer, type SequenceSelection } from './sequence-timeline-model';
import { dragBox, type Corner } from './preview-placement';

export type PreviewEditor = {
  seq: CanvasSequence;
  selection: SequenceSelection;
  onSelect: (value: SequenceSelection) => void;
  preview: (next?: CanvasSequence) => void;
  save: (next: CanvasSequence) => void;
};

type Drag = { pointer: number; x: number; y: number; frame: DOMRect; start: Region; corner?: Corner; next?: CanvasSequence; editor: PreviewEditor };

export function PreviewMedia({ item, editor, style, children }: {
  item: SequenceLayer | SequenceClip; editor?: PreviewEditor; style: CSSProperties; children: ReactNode;
}) {
  const drag = useRef<Drag | null>(null);
  const layer = 'kind' in item ? item : undefined;
  const kind = layer ? 'layer' : 'clip';
  const selected = editor?.selection?.kind === kind && editor.selection.id === item.id;
  const ordinary = layer && !layer.region;
  const movable = editor && !(ordinary && (layer.keyframes?.length || layer.rotationDeg));
  function cancel() {
    drag.current = null;
    editor?.preview();
  }
  return <div style={style} className={`absolute ${editor ? 'touch-none select-none' : 'pointer-events-none'} ${movable ? 'cursor-move' : ''}`}
    onPointerDown={e => {
      if (!editor || e.button !== 0 || !e.isPrimary) return;
      e.stopPropagation();
      e.preventDefault();
      editor.onSelect({kind, id:item.id});
      if (!movable) return;
      const el = e.currentTarget;
      const frame = el.parentElement!.getBoundingClientRect();
      const height = el.getBoundingClientRect().height * 100 / frame.height;
      if (!height || !frame.width) return;
      el.setPointerCapture(e.pointerId);
      const start = item.region ?? (layer ? rect(layer.x,layer.y,layer.scalePct,height) : {...rect(),fit:'contain' as const});
      drag.current = { pointer:e.pointerId, x:e.clientX, y:e.clientY, frame, start, editor,
        corner:(e.target as HTMLElement).dataset.corner as Corner | undefined };
    }}
    onPointerMove={e => {
      const d = drag.current;
      if (!editor || d?.pointer !== e.pointerId || d.editor.seq !== editor.seq) return;
      const dx = e.clientX-d.x, dy = e.clientY-d.y;
      if (Math.hypot(dx,dy) < 2) {
        d.next = undefined;
      } else {
        const r = dragBox(d.start,d.corner,dx*100/d.frame.width,dy*100/d.frame.height,!ordinary);
        if (r.x === d.start.x && r.y === d.start.y && r.w === d.start.w && r.h === d.start.h) d.next = undefined;
        else if (layer) d.next = patchLayer(editor.seq,item.id,ordinary ? {
          x:r.x,y:r.y,scalePct:r.w,cover:coversFrame(layer),
        } : {region:r});
        else d.next = patchClip(editor.seq,item.id,{region:r});
      }
      editor.preview(d.next);
    }}
    onPointerUp={e => {
      const d = drag.current;
      if (d?.pointer !== e.pointerId) return;
      if (editor && d.next && editor.seq === d.editor.seq) editor.save(d.next);
      cancel();
    }}
    onLostPointerCapture={e => { if (drag.current?.pointer === e.pointerId) cancel(); }}
    onPointerCancel={cancel}>
    {children}
    {selected && <div className="pointer-events-none absolute inset-0 border-2 border-[#c6f24b]">
      {movable && (['nw','ne','sw','se'] as const).map(c => <span key={c} data-corner={c}
        className="pointer-events-auto absolute grid size-6 max-h-1/2 max-w-1/2 place-items-center"
        style={{[c.startsWith('n')?'top':'bottom']:-2,[c.endsWith('w')?'left':'right']:-2,cursor:`${c}-resize`}}>
        <span className="pointer-events-none size-2.5 rounded-sm border border-black bg-[#c6f24b]" />
      </span>)}
    </div>}
  </div>;
}
