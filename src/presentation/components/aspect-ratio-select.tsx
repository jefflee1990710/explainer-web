'use client';

import {useId,useRef} from 'react';
import {ChevronDown, Scan} from 'lucide-react';

// Render the actual frame shape, rather than just a portrait/landscape glyph.
function preview(value:string) {
  const [w,h]=value.split(':').map(Number);
  return <span aria-hidden="true" className="inline-grid size-4 shrink-0 place-items-center">{w>0 && h>0 ? <span className="rounded-[2px] border border-current" style={{width:16*w/Math.max(w,h),height:16*h/Math.max(w,h)}}/> : <Scan size={14}/>}</span>;
}
export function AspectRatioSelect({value,options,onChange,label,disabled=false,display=value}:{value:string;options:readonly string[];onChange:(value:string)=>void;label:string;disabled?:boolean;display?:string}) {
  const id=useId(); const trigger=useRef<HTMLButtonElement>(null), menu=useRef<HTMLDivElement>(null);
  return <><button ref={trigger} type="button" disabled={disabled} aria-label={`${label}: ${display}`} popoverTarget={id} className="nodrag nopan flex w-full items-center gap-1.5 rounded-lg border border-white/10 bg-[#0b0e14] px-2 py-1 text-[11px] text-white/90 disabled:opacity-50" onClick={()=>{
    const rect=trigger.current?.getBoundingClientRect(); if(!rect||!menu.current)return;
    Object.assign(menu.current.style,{left:`${Math.min(rect.left,Math.max(0,window.innerWidth-130))}px`,top:`${rect.bottom}px`,bottom:'auto',maxHeight:`${window.innerHeight-rect.bottom-4}px`});
    if(rect.bottom>window.innerHeight/2) Object.assign(menu.current.style,{top:'auto',bottom:`${window.innerHeight-rect.top}px`,maxHeight:`${rect.top-4}px`});
  }}>{preview(value)}{display}<ChevronDown size={12} className="ml-auto"/></button>
  <div ref={menu} id={id} popover="auto" aria-label={label} className="nodrag nopan nowheel fixed m-0 min-w-28 overflow-auto rounded-lg border border-white/15 bg-[#12161f] p-1 text-white shadow-lg">{options.map(r=><button key={r} type="button" aria-pressed={value===r} className={`flex w-full items-center gap-2 rounded px-2 py-1 text-xs hover:bg-white/10 ${value===r?'text-[#c6f24b]':''}`} onClick={()=>{onChange(r);menu.current?.hidePopover();trigger.current?.focus();}}>{preview(r)}{r}</button>)}</div></>;
}
