import { Bot, CodeXml, Download, MessagesSquare } from 'lucide-react';

export type CanvasDrawer = 'assistant' | 'conversation' | 'scdl' | 'export';
const entries = [
  ['assistant', Bot, 'Scro 畫布助手', 'Scro Canvas Assistant'],
  ['conversation', MessagesSquare, '協作聊天室', 'Collab Chatroom'],
  ['scdl', CodeXml, 'SCDL 編輯器', 'SCDL Editor'],
  ['export', Download, '匯出與匯出設定', 'Export and settings'],
] as const;

// Keep every drawer reachable even when the panel is closed.
export function CanvasRightRail({active, select, unread, isZh}:{active:CanvasDrawer|null; select:(id:CanvasDrawer|null)=>void; unread:number; isZh:boolean}) {
  return <nav aria-label={isZh?'畫布面板':'Canvas panels'} className="absolute right-3 top-3 z-20 flex flex-col gap-1 rounded-xl border border-white/10 bg-[#12161f] p-1">
    {entries.map(([id,Icon,zh,en])=><button key={id} type="button" title={isZh?zh:en} aria-label={isZh?zh:en} aria-expanded={active===id} onClick={()=>select(active===id?null:id)} className={`relative grid size-9 cursor-pointer place-items-center rounded-lg border transition-[background-color,color,border-color,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c6f24b] motion-reduce:transition-none ${active===id ? 'border-[#c6f24b] bg-[#c6f24b] text-[#12161f] hover:bg-[#d4fa77]' : 'border-transparent text-white/65 hover:border-white/30 hover:bg-white/15 hover:text-white motion-safe:hover:scale-105'}`}><Icon size={18}/>{id==='conversation'&&unread>0&&<span className="absolute -right-1 -top-1 rounded-full bg-[#c6f24b] px-1 text-[9px] font-bold text-black">{Math.min(unread,99)}{unread>99?'+' : ''}</span>}</button>)}
  </nav>;
}
