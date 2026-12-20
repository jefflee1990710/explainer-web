import { CircleAlert, Clock, Hourglass, Loader2, Search, TriangleAlert } from 'lucide-react';
import { statusColors, type NodeIndex, type NodeRow } from './node-navigator';

// Both entry points show the same live jobs, including manual generations.
export function CanvasNodeActivity({ index, isZh, onOpen, onFocus }: {
  index: NodeIndex; isZh: boolean; onOpen: () => void; onFocus?: (rows: NodeRow[]) => void;
}) {
  const { attention, running, queued, waiting, failed } = index.counts;
  const activeCount = attention + running + queued + waiting;
  const summary = [
    attention && `${attention} ${isZh ? '需要處理' : 'Needs attention'}`,
    running && `${running} ${isZh ? '執行中' : 'Running'}`,
    queued && `${queued} ${isZh ? '排隊中' : 'Queued'}`,
    waiting && `${waiting} ${isZh ? '等待中' : 'Waiting'}`,
    failed && `${failed} ${isZh ? '失敗' : 'Failed'}`,
  ].filter(Boolean).join(' · ');
  const label = isZh ? '節點導覽' : 'Node navigator';
  if (!onFocus) return <button type="button" aria-haspopup="dialog" title={`${label} · ⌘ / Ctrl + K`} aria-label={`${label} ${summary}`}
    onClick={onOpen} className="flex h-8 shrink-0 items-center gap-1.5 rounded-[10px] border border-white/15 bg-white/5 px-2 text-xs hover:border-[#c6f24b]/50">
    <Search className="size-3.5" />
    {summary ? <><span className="hidden 2xl:inline">{summary}</span><span className="flex items-center gap-1 2xl:hidden" title={summary}>
        {attention > 0 && <><TriangleAlert className="size-3 text-amber-300" />{attention}</>}
        {waiting > 0 && <><Hourglass className="size-3 text-violet-300" />{waiting}</>}
        {running > 0 && <><Loader2 className="size-3 text-lime-300 motion-safe:animate-spin" />{running}</>}
        {queued > 0 && <><Clock className="size-3 text-blue-300" />{queued}</>}
        {failed > 0 && <><CircleAlert className="size-3 text-rose-300" />{failed}</>}
      </span></>
      : <span className="hidden lg:inline">{isZh ? '搜尋節點' : 'Find nodes'} <kbd className="text-white/50">⌘K</kbd></span>}
  </button>;
  if (!summary) return null;
  return <div className="mx-3 my-1 shrink-0 rounded-lg border border-white/10 bg-white/[.03] p-2 text-xs">
    <button type="button" className="flex w-full items-center justify-between gap-2 text-left" onClick={onOpen}>
      <span aria-live="polite">{summary}</span><span className="shrink-0 text-[#c6f24b]">{isZh ? '查看全部' : 'View all'}</span>
    </button>
    {activeCount > 0 && <div className="mt-1 flex gap-2">{index.rows.slice(0, Math.min(3, activeCount)).map(row =>
      <button type="button" key={row.id} title={`${row.name} · ${row.id}`} onClick={() => onFocus([row])}
        className="truncate hover:underline" style={{ color: statusColors[row.status] }}>{row.name}</button>)}</div>}
  </div>;
}
