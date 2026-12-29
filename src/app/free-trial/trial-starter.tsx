'use client';

import { useRef, useState } from 'react';
import { createCanvasStarterAction } from '@/presentation/actions/canvas';
import { canvasPageHref } from '@/app/app/canvas/canvas-href';
import { createOnce, type DashboardEntry } from '@/app/app/canvas/dashboard-creation';

export function TrialStarter({ zh, id }: { zh: boolean; id: 'first-video' | 'ai-images' }) {
  const lock = useRef(false);
  const [creating, setCreating] = useState<DashboardEntry | null>(null);
  const [failed, setFailed] = useState(false);
  const video = id === 'first-video';
  function open() {
    setFailed(false);
    void createOnce(lock, id, setCreating, () => createCanvasStarterAction(id),
      project => window.location.assign(canvasPageHref(project))).catch(() => setFailed(true));
  }
  return <>
    <button type="button" onClick={open} disabled={!!creating} aria-busy={!!creating}
      className="mt-5 w-full cursor-pointer rounded-full bg-[#c6f24b] px-5 py-3 font-bold text-black hover:brightness-110 disabled:cursor-wait disabled:opacity-60">
      {creating ? (zh ? '建立中…' : 'Creating…') : video ? (zh ? '開啟首支影片範本' : 'Open my first video template') : (zh ? '開啟圖片範本' : 'Open image template')}
    </button>
    {failed && <p role="alert" className="mt-2 text-sm text-amber-200">{zh ? '無法建立畫布，請重試。' : 'Could not create a canvas. Please try again.'}</p>}
  </>;
}
