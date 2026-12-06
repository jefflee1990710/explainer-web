"use client";

import { useState } from "react";
import type { CanvasPeer } from "./workspace/use-canvas-presence";

// Keep the initials visible when an account has no photo or the photo fails to load.
export function CanvasOnlineAvatars({ peers, isZh, following, toggle }: { peers: CanvasPeer[]; isZh: boolean; following: string | null; toggle: (id:string)=>void }) {
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  return <ul aria-label={isZh ? "在線工作階段" : "Online sessions"} className="flex max-w-40 items-center overflow-x-auto py-1">
    {peers.map(peer => {
      const label = `${peer.name}${peer.self ? (isZh ? "（此視窗）" : " (this window)") : ""}`;
      const selected = following === peer.id;
      const hint = peer.self ? label : `${selected ? (isZh?'停止跟隨':'Stop following') : (isZh?'跟隨游標':'Follow cursor')}: ${label}`;
      return <li key={peer.id} className="shrink-0 px-0.5"><button type="button" disabled={peer.self} aria-pressed={selected} onClick={()=>toggle(peer.id)} title={hint} aria-label={hint} className={`relative grid size-7 place-items-center overflow-hidden rounded-full border-2 bg-slate-800 text-[10px] font-semibold text-white ${selected?'ring-2 ring-white':''}`} style={{borderColor:peer.color}}>
        {peer.name.split(/\s+/).slice(0,2).map(word=>Array.from(word)[0]).join('').toUpperCase()}
        {peer.avatarUrl && !failed.has(peer.avatarUrl) && <img alt="" referrerPolicy="no-referrer" src={peer.avatarUrl} className="absolute inset-0 size-full object-cover" onError={()=>setFailed(old=>new Set(old).add(peer.avatarUrl!))} />}
      </button></li>;
    })}
  </ul>;
}
