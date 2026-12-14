"use client";

import { useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { hitLayer, strokePoint, type Layer, type Poster, type Stroke } from "./image-composer-model";
import { paint, type Assets } from "./image-composer-browser";

// Preview the gesture without filling undo history or IndexedDB on every move.
export function ComposerStage({
  doc,
  layer,
  canvas,
  assets,
  select,
  update,
  brush,
}: {
  doc: Poster;
  layer: Layer;
  canvas: RefObject<HTMLCanvasElement | null>;
  assets: Assets;
  select: (id: string) => void;
  update: (next: Layer) => void;
  brush: number;
}) {
  const scratch = useRef<HTMLCanvasElement | null>(null);
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    initial: Layer;
    next: Layer;
    stroke?: Stroke;
  } | null>(null);
  const [preview, setPreview] = useState<Layer | null>(null);
  const active = preview ?? layer;
  useLayoutEffect(() => {
    scratch.current ??= document.createElement("canvas");
    const frame = preview
      ? { ...doc, layers: doc.layers.map((l) => (l.id === preview.id ? preview : l)) }
      : doc;
    paint(canvas.current!, scratch.current, frame, assets);
  }, [doc, canvas, preview, assets]);

  function position(event: PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) * doc.width) / rect.width,
      y: ((event.clientY - rect.top) * doc.height) / rect.height,
    };
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    const { x, y } = position(event);
    const l = d.initial;
    if (d.stroke && l.kind === "image") {
      d.stroke.points.push(strokePoint(l, x, y));
      d.next = { ...l, strokes: [...l.strokes, d.stroke] };
    } else {
      d.next = { ...l, x: l.x + x - d.x, y: l.y + y - d.y };
    }
    setPreview(d.next);
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center bg-black/60 p-4 [container-type:size]">
      <div
        className="relative overflow-hidden shadow-2xl"
        style={{
          width: `min(100cqw, ${(doc.width / doc.height) * 100}cqh)`,
          aspectRatio: `${doc.width}/${doc.height}`,
          background: "repeating-conic-gradient(#222 0 25%,#333 0 50%) 0 0 / 20px 20px",
        }}
      >
        <canvas
          aria-label="Poster preview"
          className={`block size-full touch-none ${brush ? "cursor-crosshair" : "cursor-move"}`}
          ref={canvas}
          width={doc.width}
          height={doc.height}
          onPointerDown={(event) => {
            if (event.button !== 0 || drag.current) return;
            const { x, y } = position(event);
            const initial = brush ? layer : hitLayer(doc, x, y);
            if (!initial || initial.hidden) return;
            if (!brush) select(initial.id);
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = {
              id: event.pointerId,
              x,
              y,
              initial,
              next: initial,
              stroke: brush ? { width: brush / initial.w, points: [] } : undefined,
            };
            if (brush) move(event);
          }}
          onPointerMove={move}
          onLostPointerCapture={(event) => {
            const d = drag.current;
            if (!d || d.id !== event.pointerId) return;
            if (d.next !== d.initial) update(d.next);
            drag.current = null;
            setPreview(null);
          }}
        />
        {!active.hidden && !brush && (
          <div
            className="pointer-events-none absolute border border-[#c6f24b]"
            style={{
              left: `${(active.x / doc.width) * 100}%`,
              top: `${(active.y / doc.height) * 100}%`,
              width: `${(active.w / doc.width) * 100}%`,
              height: `${(active.h / doc.height) * 100}%`,
            }}
          />
        )}
      </div>
    </div>
  );
}
