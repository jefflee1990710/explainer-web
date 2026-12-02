import type { CanvasProjectDto } from '@/model/canvas-dto';

type FlowRefreshSetters = {
  setIsFlowRunning(value: boolean): void;
  setFlowWaveProgress(value: {current:number;total:number} | null): void;
  setFlowSettled(value: 'finished' | 'stopped' | null): void;
  setRunFailureIds(value: string[]): void;
};

// Authorized snapshots update controls only; graph reconciliation and viewport stay separate.
export function applyCanvasFlowRefresh(run: CanvasProjectDto['activeFlowRun'], setters: FlowRefreshSetters) {
  setters.setIsFlowRunning(run?.status === 'running');
  setters.setFlowWaveProgress(run ? {current:run.currentWave,total:run.totalWaves} : null);
  setters.setRunFailureIds([...(run?.failedNodeIds ?? [])]);
  setters.setFlowSettled(run?.status === 'stopped' ? 'stopped' : run?.status === 'completed' || run?.status === 'failed' ? 'finished' : null);
}
