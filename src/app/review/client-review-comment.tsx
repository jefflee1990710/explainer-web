'use client';

import React, { useState, type RefObject } from 'react';
import type { ClientComment } from '@/model/canvas-review';

const field = 'min-w-0 rounded-lg border border-white/15 bg-[#10141c] p-2 text-white';

export function ClientReviewComment({video,send}:{
  video?:RefObject<HTMLVideoElement|null>;
  send:(input:ClientComment)=>Promise<boolean>;
}) {
  const [nickname,setNickname] = useState('');
  const [text,setText] = useState('');
  const [seconds,setSeconds] = useState('');
  const [status,setStatus] = useState<'idle'|'sending'|'sent'|'failed'>('idle');
  async function submit() {
    if (status==='sending') return;
    setStatus('sending');
    const ok = await send({nickname,text,...(video && seconds!=='' ? {seconds:Number(seconds)} : {})}).catch(()=>false);
    if (ok) { setText(''); setSeconds(''); }
    setStatus(ok?'sent':'failed');
  }
  return <form className="rounded-xl border border-white/15 p-4 text-sm" onSubmit={e=>{e.preventDefault();void submit();}}>
    <fieldset disabled={status==='sending'} className="grid min-w-0 gap-3">
      <legend className="mb-3 font-semibold">Private feedback to the team · 留言僅團隊可見</legend>
      <div className="flex flex-wrap gap-2">
        <input required className={`${field} flex-1`} aria-label="Nickname · 暱稱" placeholder="Nickname · 暱稱" maxLength={40} value={nickname} onChange={e=>setNickname(e.target.value)}/>
        {video && <><input type="number" min={0} max={86400} step="any" className={field} aria-label="Seconds · 秒數" placeholder="Seconds · 秒數（選填）" value={seconds} onChange={e=>setSeconds(e.target.value)}/>
          <button type="button" className={`${field} hover:bg-white/10`} onClick={()=>{
            // Round down to avoid exceeding the duration on the final frame.
            if (video.current) setSeconds(String(Math.floor(video.current.currentTime*100)/100));
          }}>Use playhead · 目前時間</button></>}
      </div>
      <textarea required className={field} aria-label="Comment · 留言" placeholder="Comment · 留言" maxLength={1500} value={text} onChange={e=>{setText(e.target.value);setStatus('idle');}}/>
      <button className="justify-self-start rounded-lg bg-[#c6f24b] px-4 py-2 font-semibold text-black disabled:opacity-50" disabled={!nickname.trim() || !text.trim()}>Send · 送出</button>
    </fieldset>
    {status==='sent' && <p role="status">Sent to the team. · 已送交團隊。</p>}
    {status==='failed' && <p role="alert">Check the link and time, then retry in a minute. · 請確認連結和時碼，一分鐘後重試。</p>}
  </form>;
}
