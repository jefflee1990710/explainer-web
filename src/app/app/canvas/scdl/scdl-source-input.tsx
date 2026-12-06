'use client';
import {useMemo,useRef} from 'react';

// React escapes every token. The textarea remains the accessible editing surface.
export function ScdlSourceInput({text,onChange}:{text:string;onChange:(value:string)=>void}) {
  const preview=useRef<HTMLPreElement>(null);
  const tokens=useMemo(()=>text.length>150000?text:text.split(/(<\/?[\w:-]+|\/?>|[\w:-]+\s*=|"[^"\n]*"|'[^'\n]*'|&(?:#\d+|\w+);)/g).map((part,i)=>i%2?<span key={i} className={part.startsWith('<')||part.endsWith('>')?'text-sky-300':part.endsWith('=')?'text-violet-300':'text-amber-200'}>{part}</span>:part),[text]);
  const layout='absolute inset-0 m-0 box-border h-full w-full whitespace-pre p-2 font-mono text-xs leading-5 tracking-normal';
  return <div className="relative h-48 min-h-32 resize-y overflow-hidden rounded bg-slate-950">
    <pre ref={preview} aria-hidden="true" className={`${layout} pointer-events-none overflow-hidden text-slate-200`}>{tokens}{'\n'}</pre>
    <textarea aria-label="SCDL XML" wrap="off" autoCapitalize="off" spellCheck={false} value={text} onChange={e=>onChange(e.target.value)} onScroll={e=>{if(preview.current){preview.current.scrollTop=e.currentTarget.scrollTop;preview.current.scrollLeft=e.currentTarget.scrollLeft;}}} className={`${layout} resize-none overflow-auto bg-transparent text-transparent caret-white selection:bg-sky-500/35`} />
  </div>;
}
