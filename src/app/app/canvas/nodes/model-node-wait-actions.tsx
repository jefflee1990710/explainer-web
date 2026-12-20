import { CircleAlert, Clock } from 'lucide-react';
import type { WaitInfo } from '@/service/canvas/core/execution-monitor';

// Resolve the existing reservation, never start a second job from a waiting card.
export function ModelNodeWaitActions({ wait, id, isZh, onResolveWait }: {
  wait: WaitInfo; id: string; isZh: boolean;
  onResolveWait?: (nodeId: string, runAnyway: boolean) => void;
}) {
  const blocked = wait.blockers.length > 0;
  const canAct = wait.canResolve && onResolveWait;
  const reuse = canAct && !!wait.outdatedInputs?.length;
  const Icon = blocked ? CircleAlert : Clock;
  return <div className="nodrag flex flex-col gap-1.5 text-xs">
    <button type="button" disabled={!reuse} onClick={() => onResolveWait?.(id, true)}
      className={`flex items-center justify-center gap-1.5 rounded-[10px] px-3 py-2 font-bold enabled:cursor-pointer enabled:hover:bg-amber-500/25 ${blocked ? 'bg-amber-500/15 text-amber-200 inset-ring inset-ring-amber-400/50' : 'bg-white/8 text-sky-200'}`}>
      <Icon className="size-3.5 shrink-0" />
      {reuse ? (isZh ? '上游已過期，仍要執行' : 'Upstream Outdated, Run Anyway')
        : blocked ? (isZh ? '需要處理' : 'Needs Attention') : (isZh ? '等候上游完成…' : 'Waiting for upstream…')}
    </button>
    {canAct && <button type="button" className="cursor-pointer py-1 text-white/65 hover:text-white hover:underline"
      onClick={() => onResolveWait(id, false)}>{isZh ? '取消等待' : 'Cancel Waiting'}</button>}
  </div>;
}
