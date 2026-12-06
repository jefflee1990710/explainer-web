"use client";

import { useEffect, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useReactFlow } from "@xyflow/react";
import { CanvasOnlineAvatars } from "./canvas-online-avatars";
import { CanvasRemoteCursors } from "./canvas-remote-cursors";
import { useCanvasPresence } from "./workspace/use-canvas-presence";

// Isolate presence updates from the graph editor and its autosave state.
export function CanvasCollaborators({ canvasId, pane, avatars, isZh }: {
  canvasId: string; pane: RefObject<HTMLDivElement | null>; avatars: HTMLDivElement | null; isZh: boolean;
}) {
  const { peers, publishCursor } = useCanvasPresence(canvasId);
  const { screenToFlowPosition } = useReactFlow();
  const publish = useRef(publishCursor);
  useEffect(() => { publish.current = publishCursor; }, [publishCursor]);
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const move = (event: PointerEvent) => publish.current(screenToFlowPosition({ x:event.clientX, y:event.clientY }));
    const leave = () => publish.current(null);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
    window.addEventListener('blur', leave);
    return () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave); window.removeEventListener('blur', leave); };
  }, [pane, screenToFlowPosition]);
  return <>
    {avatars && createPortal(<CanvasOnlineAvatars peers={peers} isZh={isZh} />, avatars)}
    <CanvasRemoteCursors peers={peers.filter(peer => !peer.self)} />
  </>;
}
