"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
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
  const { screenToFlowPosition, setCenter, getZoom } = useReactFlow();
  const [following,setFollowing] = useState<string|null>(null);
  const target = peers.find(p=>p.id===following && !p.self);
  const targetId = target?.id, x = target?.cursor?.x, y = target?.cursor?.y;
  useEffect(()=>{
    if (!following) return;
    if (!targetId) { setFollowing(null); return; }
    const stop = (event:KeyboardEvent)=>{if(event.key==='Escape') setFollowing(null);};
    window.addEventListener('keydown',stop);
    return ()=>window.removeEventListener('keydown',stop);
  },[following,targetId]);
  // Presence uses flow coordinates; never copy the other browser's zoom level.
  useEffect(()=>{
    if (!targetId || x===undefined || y===undefined) return;
    const frame=requestAnimationFrame(()=>{void setCenter(x,y,{zoom:getZoom(),duration:0});});
    return ()=>cancelAnimationFrame(frame);
  },[targetId,x,y,setCenter,getZoom]);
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
    {avatars && createPortal(<CanvasOnlineAvatars peers={peers} isZh={isZh} following={following} toggle={id=>setFollowing(prev=>prev===id?null:id)} />, avatars)}
    <CanvasRemoteCursors peers={peers.filter(peer => !peer.self)} />
  </>;
}
