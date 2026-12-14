'use client';

import { useEffect, useRef, useState } from 'react';
import { Activity } from 'lucide-react';
import { canvasMetrics, type createMetrics } from './workspace/local-metrics';

type Session = ReturnType<typeof createMetrics>;
const ms = (value: number | null) => value === null ? '—' : `${value} ms`;

export function CanvasMetricsButton({ isZh }: { isZh: boolean }) {
  const button = useRef<HTMLButtonElement>(null);
  const [data, setData] = useState<ReturnType<Session['snapshot']> | null>(null);
  const enabled = !!data;
  useEffect(() => {
    if (!enabled) return;
    const session = canvasMetrics.current();
    if (!session) return;
    const root = button.current?.closest<HTMLElement>('.react-flow');
    // Input to the next animation callback is a proxy for responsiveness, not paint time.
    let frame = 0;
    function sample({ timeStamp }: Event) {
      if (frame || document.hidden) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!document.hidden) session?.frame(performance.now() - timeStamp);
      });
    }
    const events = ['pointerdown', 'pointerup', 'keydown', 'wheel'];
    events.forEach(name => root?.addEventListener(name, sample, { capture: true, passive: true }));
    const observer = typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('resource')
      ? new PerformanceObserver(list => {
          for (const entry of list.getEntries()) session.bytes((entry as PerformanceResourceTiming).transferSize);
        }) : null;
    observer?.observe({ entryTypes: ['resource'] });
    const timer = window.setInterval(() => setData(session.snapshot()), 500);
    return () => {
      clearInterval(timer);
      cancelAnimationFrame(frame);
      observer?.disconnect();
      events.forEach(name => root?.removeEventListener(name, sample, true));
      canvasMetrics.stop();
    };
  }, [enabled]);

  const label = enabled ? (isZh ? '停止並清除量測' : 'Stop and clear metrics') : (isZh ? '開始本機量測' : 'Start local metrics');
  return <div className="relative nodrag nopan">
    <button ref={button} type="button" title={label} aria-label={label} aria-pressed={enabled}
      onClick={() => setData(enabled ? null : canvasMetrics.start().snapshot())}
      className="grid h-8 w-8 cursor-pointer place-items-center rounded-[10px] border border-white/10 bg-[#12161f]/90 text-white/75 shadow-lg backdrop-blur-md hover:text-white aria-pressed:text-[#c6f24b]">
      <Activity className="h-3.5 w-3.5" />
    </button>
    {data && <section className="absolute -right-10 bottom-10 w-64 space-y-1 rounded-xl border border-white/10 bg-[#12161f]/95 p-3 text-xs tabular-nums text-white/85 shadow-lg">
      <strong>{isZh ? '本機量測 · 自啟用起' : 'Local metrics · since start'}</strong>
      <p>{isZh ? '首次預覽' : 'First preview'} · {ms(data.previewMs)}</p>
      <p>{isZh ? '首次啟動下載' : 'First export handoff'} · {ms(data.exportMs)}</p>
      <p>{isZh ? '提交連線（接受／拒絕）' : 'Submitted links (OK / rejected)'} · {data.connected} / {data.rejected}</p>
      <p>{isZh ? '輸入至下一幀' : 'Input to frame'} p95 · {ms(data.frameP95)} ({data.samples})</p>
      <p>{isZh ? '頁面可見傳輸量' : 'Reported page transfers'} · {typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('resource') ? `${(data.transferBytes / 1024).toFixed(1)} KiB` : '—'}</p>
      <button type="button" className="text-[#c6f24b]" onClick={() => setData(null)}>{label}</button>
    </section>}
  </div>;
}
