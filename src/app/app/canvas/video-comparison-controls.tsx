'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { Pause, Play } from 'lucide-react';
import { syncVideos, type ComparisonState } from './video-comparison-sync';

// Keep playback updates local so the surrounding graph and analyzer stay untouched.
export function VideoComparisonControls({ left, right, isZh }: {
  left: RefObject<HTMLVideoElement | null>;
  right: RefObject<HTMLVideoElement | null>;
  isZh: boolean;
}) {
  const [linked, setLinked] = useState(true);
  const [state, setState] = useState<ComparisonState>({ time: 0, duration: 0, playing: false, failed: false });
  const controller = useRef<ReturnType<typeof syncVideos> | null>(null);
  useEffect(() => {
    const a = left.current, b = right.current;
    if (!a || !b) return;
    if (!linked) return;
    controller.current = syncVideos(a, b, setState);
    return () => {
      controller.current?.dispose();
      controller.current = null;
    };
  }, [left, right, linked]);

  const action = state.playing ? (isZh ? '暫停兩段影片' : 'Pause both') : (isZh ? '播放兩段影片' : 'Play both');
  return <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs text-white/80">
    <label className="flex items-center gap-1.5"><input type="checkbox" checked={linked} onChange={e => setLinked(e.target.checked)} className="accent-[#c6f24b]" />{isZh ? '同步播放' : 'Sync playback'}</label>
    {linked && <>
      <button type="button" aria-label={action} title={action} disabled={!state.duration} onClick={() => controller.current?.toggle()}
        className="rounded-lg bg-[#c6f24b] p-2 text-[#11141b] disabled:opacity-40">
        {state.playing ? <Pause size={14} /> : <Play size={14} />}
      </button>
      <input type="range" aria-label={isZh ? '同步跳轉' : 'Seek both'} min={0} max={state.duration} step={0.01} value={state.time}
        disabled={!state.duration} onChange={e => controller.current?.seek(e.target.valueAsNumber)} className="min-w-20 flex-1 accent-[#c6f24b]" />
      <span className="tabular-nums">{state.time.toFixed(2)} / {state.duration.toFixed(2)}s</span>
      {state.failed ? <span role="alert" className="text-amber-200">{isZh ? '無法同步播放，請重試或取消同步。' : 'Playback failed. Retry or turn off sync.'}</span>
        : <span className="text-white/60">{isZh ? '使用左側音訊，於較短影片結束時停止。' : 'Left audio · Stops at the shorter clip.'}</span>}
    </>}
  </div>;
}
