import type { CanvasViewport } from '@/model/canvas';
import type { FlowNode } from './canvas-graph-state';
import { JOB_POLL_INTERVAL_MS } from './canvas-timing';

// Keep polling providers without callbacks, even when their cards are out of view.
export function dueCanvasJobs(nodes: readonly FlowNode[], viewport: CanvasViewport,
  width: number, height: number, hidden: boolean, last: Map<string, number>, now: number) {
  const due = new Set<string>();
  const active = new Set<string>();
  for (const node of nodes) {
    const { lastJobId, status } = node.data;
    if (node.type !== 'model' || !lastJobId || (status !== 'queued' && status !== 'running')) continue;
    active.add(lastJobId);
    const x = node.position.x * viewport.zoom + viewport.x;
    const y = node.position.y * viewport.zoom + viewport.y;
    // Be conservative for grouped and unmeasured nodes near the viewport boundary.
    const onscreen = node.parentId || (x <= width && y <= height &&
      x + (node.measured?.width ?? node.width ?? 600) * viewport.zoom >= 0 &&
      y + (node.measured?.height ?? node.height ?? 900) * viewport.zoom >= 0);
    const interval = hidden ? 30_000 : onscreen ? JOB_POLL_INTERVAL_MS : 12_000;
    const previous = last.get(lastJobId);
    if (previous === undefined || now - previous >= interval) due.add(lastJobId);
  }
  for (const id of last.keys()) if (!active.has(id)) last.delete(id);
  return [...due];
}

// A fixed trailing window prevents continuous writes from starving the refresh.
export function createGraphRefresh(refresh: () => void, visible: () => boolean) {
  let scheduled: ReturnType<typeof setTimeout> | undefined;
  let next = 0;
  let disposed = false;
  return {
    request() {
      if (disposed || !visible() || scheduled !== undefined) return;
      scheduled = setTimeout(() => {
        scheduled = undefined;
        if (disposed || !visible()) return;
        next = Date.now() + 1000;
        refresh();
      }, Math.max(75, next - Date.now()));
    },
    dispose() {
      disposed = true;
      clearTimeout(scheduled);
    },
  };
}
