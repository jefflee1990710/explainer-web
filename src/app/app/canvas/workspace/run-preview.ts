import type { CanvasNode, CanvasEdge } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { estimateCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';
import { computeExecutionWaves } from '@/service/canvas/core/graph';
import { STYLE_TRANSFER_MODEL_ID } from '@/service/canvas/core/style-transfer';
import { determineNodeExecutionDecision, upstreamRunState } from '@/service/canvas/core/upstream';
import { flowRerunNodeIds } from '@/service/canvas/core/stale-outputs';

export type RunMode = 'reuse' | 'all' | 'draft' | 'failed';

// Draft stops before video generation and its dependants. Keep the saved settings intact.
export function runPreview(nodes: CanvasNode[], edges: CanvasEdge[], catalog: readonly CanvasModelSpec[], mode: RunMode, locked: ReadonlySet<string> = new Set(), upstreamIds?: readonly string[]) {
  const scope = upstreamIds && new Set(upstreamIds);
  const reusedEdges = scope ? edges.filter(edge => !scope.has(edge.source)) : [];
  const specs = new Map(catalog.map(spec => [spec.id,spec]));
  const byId = new Map(nodes.map(node => [node.id,node]));
  const rerun = new Set(flowRerunNodeIds(nodes,edges));
  const skipped = new Set(locked);
  const parents = new Map<string,string[]>();
  const references = new Map<string, number>();
  for (const edge of edges) {
    if (edge.targetHandle === 'refImages') references.set(edge.target, (references.get(edge.target) ?? 0) + 1);
    const sources = parents.get(edge.target) ?? [];
    sources.push(edge.source);
    parents.set(edge.target,sources);
  }
  let reused = 0, variable = 0, estimate = 0;
  const ids: string[] = [];
  for (const id of computeExecutionWaves(nodes,edges).flat()) {
    const {data} = byId.get(id)!;
    if (scope && !scope.has(id)) continue;
    if (scope && (data.status === 'queued' || data.status === 'running' || upstreamRunState(nodes,reusedEdges,id,locked) === null)) throw new Error('Upstream busy');
    const spec = specs.get(data.modelId ?? '');
    if (locked.has(id) || parents.get(id)?.some(source=>skipped.has(source)) ||
        (mode === 'draft' && spec?.output.type !== 'text' && spec?.output.type !== 'image')) {
      skipped.add(id);
      continue;
    }
    if (determineNodeExecutionDecision(byId.get(id)!, mode === 'all' || rerun.has(id)) === 'reuse') {
      reused++;
      continue;
    }
    if (mode === 'failed' && data.status !== 'failed') continue;
    ids.push(id);
    if (data.status === 'running' || data.status === 'queued') continue;
    // Style Transfer bills the selected image backend, not the placeholder tool.
    if (!spec || spec.basePriceUsd === null || spec.category === 'text' || spec.id === 'scro:normal-estimation' || (scope && spec.id === STYLE_TRANSFER_MODEL_ID)) variable++;
    else estimate += estimateCanvasModelCostUsd(spec, {...data,referenceImages:references.get(id) ?? 0});
  }
  // A scoped confirmation must never omit a locked or missing step.
  if (scope && ids.length !== scope.size) throw new Error('Upstream scope changed');
  return {ids,variable,reused,estimate};
}
