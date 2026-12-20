import type { WaitInfo } from '@/service/canvas/core/execution-monitor';
import type { NodeRow } from './node-navigator';

export function CanvasNodeWaitDetails({ wait, nodeId, byId, isZh, onFocus, onResolveWait }: {
  wait: WaitInfo;
  nodeId: string;
  byId: ReadonlyMap<string, NodeRow>;
  isZh: boolean;
  onFocus: (rows: NodeRow[]) => void;
  onResolveWait?: (nodeId: string, runAnyway: boolean) => void;
}) {
  const reasons = isZh
    ? { outdated: '輸出已過期', missing: '缺少輸出', failed: '執行失敗', cycle: '循環依賴' }
    : { outdated: 'Outdated output', missing: 'Missing output', failed: 'Failed', cycle: 'Circular dependency' };
  return <div className="flex w-full flex-wrap items-center gap-1.5 pb-2.5 pl-5 text-xs">
    {!wait.blockers.length && <span className="text-white/55">{isZh ? '等待上游節點完成' : 'Waiting for upstream nodes'}</span>}
    {wait.blockers.map(({ id, reason }) => {
      // Use the full index: the root cause may be outside the current filter.
      const target = byId.get(id);
      return <button key={`${id}:${reason}`} type="button" title={id} disabled={!target}
        className="max-w-full truncate rounded-md bg-amber-300/10 px-2 py-1 text-amber-200 enabled:hover:underline disabled:opacity-70"
        onClick={() => target && onFocus([target])}>{target?.name ?? id} · {reasons[reason]}</button>;
    })}
    {wait.canResolve && onResolveWait && <div className="ml-auto flex flex-wrap gap-1.5">
      {wait.outdatedInputs && <button type="button" className="rounded-md bg-white/10 px-2 py-1 text-[#c6f24b] hover:bg-white/15"
        onClick={() => onResolveWait(nodeId, true)}>{isZh ? '仍要執行' : 'Run Anyway'}</button>}
      <button type="button" className="rounded-md bg-white/10 px-2 py-1 text-white/80 hover:bg-white/15"
        onClick={() => onResolveWait(nodeId, false)}>{isZh ? '取消等待' : 'Cancel Waiting'}</button>
    </div>}
  </div>;
}
