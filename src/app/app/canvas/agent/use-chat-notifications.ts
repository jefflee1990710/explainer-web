'use client';
import {useEffect,useRef,useState} from 'react';
import {canvasChatUnreadAction} from '@/presentation/actions/canvas-conversation';
import {CANVAS_CHAT_EVENT} from '@/service/canvas/core/realtime';

// Keep a read cursor per mounted canvas session. Ignore history on the first visit.
export function useChatNotifications(canvasId:string, reading:boolean, isZh:boolean, open:()=>void) {
  const [count,setCount]=useState(0);
  const [permission,setPermission]=useState<NotificationPermission|'unsupported'>('unsupported');
  const read=useRef<string|undefined>(undefined), seen=useRef<string|null>(null);
  const active=useRef(reading), openRoom=useRef(open), refresh=useRef<()=>void>(()=>{});
  useEffect(()=>{openRoom.current=open; active.current=reading; refresh.current();},[reading,open]);
  useEffect(()=>{
    let alive=true, busy=false, queued=false;
    read.current=undefined; seen.current=null;
    const latestNotifications=new Set<Notification>();
    async function sync(){
      if(busy){queued=true;return;} busy=true;
      try {
        const result=await canvasChatUnreadAction(canvasId,read.current);
        if(!alive)return;
        const visible=active.current && document.visibilityState==='visible' && document.hasFocus();
        const initial=read.current===undefined;
        if(initial || visible) read.current=result.latest??'000000000000000000000000';
        setCount(initial||visible?0:result.count);
        if(!initial && !visible && result.count && result.latest!==seen.current && 'Notification' in window && Notification.permission==='granted'){
          try {const notification=new Notification(isZh?'協作對話有新訊息':'New canvas chat message',{icon:'/logo-mark.png',body:isZh?'點選以開啟這張畫布的協作對話。':'Click to open this canvas conversation.',tag:`scro-chat-${canvasId}`});
          latestNotifications.add(notification);notification.onclose=()=>latestNotifications.delete(notification);notification.onclick=()=>{window.focus();openRoom.current();notification.close();};}catch{/* Badge works when desktop delivery is unavailable. */}
        }
        seen.current=result.latest;
      } catch {if(alive)setCount(0);} finally {busy=false;if(alive&&queued){queued=false;void sync();}}
    }
    const trigger=()=>void sync();refresh.current=trigger;
    const event=(e:Event)=>{if((e as CustomEvent).detail===canvasId)trigger();};
    setPermission('Notification' in window?Notification.permission:'unsupported');trigger();
    window.addEventListener(CANVAS_CHAT_EVENT,event);window.addEventListener('focus',trigger);document.addEventListener('visibilitychange',trigger);
    const timer=window.setInterval(trigger,30000);
    return ()=>{alive=false;refresh.current=()=>{};clearInterval(timer);window.removeEventListener(CANVAS_CHAT_EVENT,event);window.removeEventListener('focus',trigger);document.removeEventListener('visibilitychange',trigger);for(const n of latestNotifications)n.close();};
  },[canvasId,isZh]);
  async function enable(){if('Notification' in window)try{setPermission(await Notification.requestPermission());}catch{setPermission('unsupported');}}
  return {count,permission,enable};
}
