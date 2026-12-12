'use client';

import { NodeToolbar, Position } from '@xyflow/react';
import { Bot, MessagesSquare } from 'lucide-react';

export type NodeShortcutTarget = 'assistant' | 'conversation';
// Bottom padding bridges the hover area between the node and its portaled toolbar.
export function CanvasNodeShortcuts({id,isZh,onPick,onLeave}:{id:string;isZh:boolean;onPick:(id:string,target:NodeShortcutTarget)=>void;onLeave:()=>void}) {
  return <NodeToolbar nodeId={id} position={Position.Top} isVisible offset={0}>
    <div data-node-chat-toolbar={id} className="pb-1.5" onMouseLeave={event=>{
      const next = event.relatedTarget;
      if (next instanceof Element && next.closest('.react-flow__node')?.getAttribute('data-id') === id) return;
      onLeave();
    }}>
    <div className="nodrag nopan flex gap-1 rounded-lg border border-white/15 bg-[#12161f] p-1 shadow-lg" onPointerDown={e=>e.stopPropagation()}>
      {(['assistant','conversation'] as const).map(target=>{
        const Icon=target==='assistant'?Bot:MessagesSquare;
        const label=target==='assistant'?(isZh?'加入 Scro Assistant':'Add to Scro Assistant'):(isZh?'加入協作聊天室':'Add to Collab Chatroom');
        return <button key={target} type="button" title={label} aria-label={label} className="flex h-7 items-center gap-1.5 whitespace-nowrap rounded px-2 text-xs font-medium text-white/75 hover:bg-white/10 hover:text-[#c6f24b]" onClick={e=>{e.stopPropagation();onPick(id,target);}}><Icon size={15} className="shrink-0" aria-hidden="true"/><span>{label}</span></button>;
      })}
    </div>
    </div>
  </NodeToolbar>;
}
