export type DockTab = 'assistant' | 'conversation';

// The private assistant and shared room have separate composers and history.
export function CanvasDockTabs({ tab, select, isZh, unread }: {unread:number;tab:DockTab;select:(tab:DockTab)=>void;isZh:boolean}) {
  return <nav aria-label={isZh?'對話分頁':'Conversations'} className="flex shrink-0 gap-1 border-b border-white/10 p-1">
    {(['assistant','conversation'] as const).map(id=><button key={id} type="button" aria-pressed={tab===id} onClick={()=>select(id)} className={`flex-1 rounded-md px-2 py-1.5 text-xs font-semibold ${tab===id?'bg-white/10 text-[#c6f24b]':'text-white/60 hover:bg-white/5'}`}>{id==='assistant'?(isZh?'畫布助手':'Canvas Assistant'):(isZh?'協作對話':'Collab Conversation')}{id==='conversation'&&unread>0&&<span className="ml-1 rounded-full bg-[#c6f24b] px-1.5 text-black" aria-label={`${unread} ${isZh?'則未讀':'unread'}`}>{unread>99?'99+':unread}</span>}</button>)}
  </nav>;
}
