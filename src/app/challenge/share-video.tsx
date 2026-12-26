'use client';

import { useState } from 'react';

export function ShareVideo({ zh }: { zh: boolean }) {
  const [status, setStatus] = useState('');
  const text = zh ? '我用 Scro 製作了這段 AI 影片，參加 #ScroChallenge！\nhttps://scro.io/challenge' : 'I made this AI video in Scro for the #ScroChallenge contest!\nhttps://scro.io/challenge';
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus(zh ? '已複製' : 'Copied');
    } catch { setStatus(zh ? '請手動複製上方文案' : 'Select and copy the text above'); }
  }
  return <div className="space-y-3">
    <p>{zh ? '先下載原片，再到 X 手動附上同一影片並公開發佈。' : 'Download the original, then attach that same video manually to your public X post.'}</p>
    <p className="select-all whitespace-pre-line rounded-xl bg-white/10 p-4">{text}</p>
    <button type="button" className="mr-5 underline" onClick={copy}>{zh ? '複製文案' : 'Copy text'}</button>
    <a href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className="underline">{zh ? '在 X 撰寫貼文' : 'Compose on X'}</a>
    <p role="status">{status}</p>
  </div>;
}
