'use client';

import { useCallback, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { resolveCanvasWaitAction } from '@/presentation/actions/canvas-wait';
import type { WaitMap } from '@/service/canvas/core/execution-monitor';

// Poll snapshots change identity every tick; only a new blocking episode should notify.
export function useExecutionMonitor(canvasId: string, waits: WaitMap, isZh: boolean, openNavigator: () => void) {
  const seen = useRef(new Set<string>());
  const pending = useRef(new Set<string>());
  const active = useRef(canvasId);
  const blocked = JSON.stringify([...waits].filter(([, w]) => w.blockers.length)
    .map(([id, w]) => `${w.flowRunId}:${id}`).sort());
  useEffect(() => {
    active.current = canvasId;
    seen.current.clear();
    return () => { toast.dismiss(`wait:${canvasId}`); };
  }, [canvasId]);
  useEffect(() => {
    const ids: string[] = JSON.parse(blocked);
    const current = new Set(ids);
    for (const key of seen.current) if (!current.has(key)) seen.current.delete(key);
    if (!ids.length) { toast.dismiss(`wait:${canvasId}`); return; }
    if (ids.every(key => seen.current.has(key))) return;
    const timer = window.setTimeout(() => {
      seen.current = current;
      toast.warning(isZh ? `${ids.length} 個節點需要處理` : `${ids.length} ${ids.length === 1 ? 'node needs' : 'nodes need'} attention`, {
        id: `wait:${canvasId}`,
        description: isZh ? '上游輸出尚未就緒，流程無法自行繼續。' : 'Upstream inputs need your attention before work can continue.',
        action: { label: isZh ? '查看原因' : 'View blockers', onClick: openNavigator },
      });
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [blocked, canvasId, isZh, openNavigator]);

  return useCallback(async (nodeId: string, runAnyway: boolean) => {
    const wait = waits.get(nodeId);
    if (!wait?.canResolve || (runAnyway && !wait.outdatedInputs?.length)) return;
    const key = `${canvasId}:${wait.flowRunId}:${nodeId}`;
    if (pending.current.has(key)) return;
    pending.current.add(key);
    try {
      const result = await resolveCanvasWaitAction({ canvasId, flowRunId: wait.flowRunId, nodeId,
        ...(runAnyway ? { outdatedInputs: wait.outdatedInputs } : {}) });
      if (active.current !== canvasId) return;
      if (!result.ok) toast.error(isZh ? '工作流已變更或正在執行。請確認最新輸入後重試。' : 'The workflow changed or is busy. Check the latest inputs and try again.');
      else toast.success(runAnyway ? (isZh ? '已確認使用現有輸出' : 'Existing outputs approved') : (isZh ? '已取消等待' : 'Waiting cancelled'));
    } catch {
      if (active.current === canvasId) toast.error(isZh ? '無法更新等待狀態，請重試。' : 'Could not update this wait. Please retry.');
    } finally { pending.current.delete(key); }
  }, [canvasId, waits, isZh]);
}
