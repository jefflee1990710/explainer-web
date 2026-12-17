import type { CanvasNode } from '@/model/canvas';

// Wait for fresh jobs so a rerun never reviews the previous preview.
export function completedReviewTargets(before: Map<string,string | undefined>, nodes: readonly CanvasNode[]) {
  const ready: string[] = [];
  for (const [id, job] of before) {
    const data = nodes.find(n => n.id === id)?.data;
    if (!data || data.status === 'failed') return [];
    if (!data.lastJobId || data.lastJobId === job || data.status !== 'completed') return null;
    if (data.outputUrl && (data.outputKind === 'video' || data.outputKind === 'image')) ready.push(id);
  }
  return ready.slice(-4);
}
