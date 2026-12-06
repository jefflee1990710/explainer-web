"use client";

import { useViewport } from "@xyflow/react";
import type { CanvasPeer } from "./workspace/use-canvas-presence";

export function CanvasRemoteCursors({ peers }: { peers: CanvasPeer[] }) {
  const viewport = useViewport();
  return <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-40 overflow-hidden">
    {peers.map((peer) => peer.cursor ? <div key={peer.id} className="absolute left-0 top-0" style={{
      transform: `translate(${peer.cursor.x * viewport.zoom + viewport.x}px, ${peer.cursor.y * viewport.zoom + viewport.y}px)`,
      color: peer.color,
    }}>
      <svg width="18" height="24" viewBox="0 0 18 24"><path d="M1 1L16 15L9 16L6 22Z" fill="currentColor" stroke="#111827" strokeWidth="1.5" /></svg>
      <span className="ml-3 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold text-slate-950" style={{ background: peer.color }}>{peer.name}</span>
    </div> : null)}
  </div>;
}
