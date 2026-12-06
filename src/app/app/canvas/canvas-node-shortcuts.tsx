'use client';

import { NodeToolbar, Position } from '@xyflow/react';
import { Bot, MessagesSquare } from 'lucide-react';

export type NodeShortcutTarget = 'assistant' | 'conversation';
// React Flow anchors each toolbar to its selected node under pan and zoom.
export function CanvasNodeShortcuts({id,isZh,onPick}:{id:string;isZh:boolean;onPick:(id:string,target:NodeShortcutTarget)=>void}) {
  return <NodeToolbar nodeId={id} position={Position.Top} isVisible offset={6}>
    <div className="nodrag nopan flex gap-1 rounded-lg border border-white/15 bg-[#12161f] p-1 shadow-lg" onPointerDown={e=>e.stopPropagation()}>
      {(['assistant','conversation'] as const).map(target=>{
        const Icon=target==='assistant'?Bot:MessagesSquare;
        const label=target==='assistant'?(isZh?'加入 Scro 畫布助手':'Add to Scro Assistant'):(isZh?'加入協作對話':'Add to Collab Chat');
        return <button key={target} type="button" title={label} aria-label={label} className="grid size-7 place-items-center rounded text-white/75 hover:bg-white/10 hover:text-[#c6f24b]" onClick={e=>{e.stopPropagation();onPick(id,target);}}><Icon size={15}/></button>;
      })}
    </div>
  </NodeToolbar>;
}
