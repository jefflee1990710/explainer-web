import type { CanvasAgentOp } from '@/model/canvas-agent';
import { describeChange } from '@/service/canvas-agent/change-summary';

export function CanvasAgentChangeScope({ ops, isZh }: { ops: CanvasAgentOp[]; isZh: boolean }) {
  return <details className="w-full rounded-xl border border-white/10 p-2 text-xs text-white/70">
    <summary className="cursor-pointer">{isZh ? '變更範圍' : 'Change scope'} · {ops.length}</summary>
    <ul className="mt-2 max-h-52 space-y-1 overflow-y-auto break-all">
      {ops.map((op, i) => <li key={i}>{describeChange(op, isZh)}</li>)}
    </ul>
  </details>;
}
