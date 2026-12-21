import type { CanvasEdge, CanvasNode } from '@/model/canvas';
import { isExplainerPlannerNode } from '@/service/canvas/directors/explainer-planner';
import { isScroDirectorNode } from '@/service/canvas/directors/scro-director';
import { downstreamNodeIds, isOutputStale, outdatedNodeReasons } from './stale-outputs';
import { replanBeforeRun } from '../directors/director-replan-run';
import { computeExecutionWaves } from './graph/waves';
import { extractMediaUrl } from './graph/inputs';

const mediaHandles = new Set(['image', 'startImage', 'endImage', 'video', 'refAudio', 'overlayVideo', 'refImages', 'videos', 'audios']);

export type OutdatedInputs = readonly { id: string; outputUrl: string }[];

export function isBusyStatus(status: string | undefined): boolean {
  return status === 'queued' || status === 'running';
}

// Only an intact preview can be reused. Background text may survive a cleared preview.
function outputState(node: CanvasNode) {
  if (node.type !== 'model' && node.type !== 'character') return 'ready';
  if (isExplainerPlannerNode(node) || isScroDirectorNode(node)) return 'ready';
  const { data } = node;
  if (isBusyStatus(data.status) || data.status === 'failed') return 'waiting';
  if (data.outputUrl?.trim()) return isOutputStale(data) ? 'outdated' : 'ready';
  return data.staleOutputUrl || (node.type === 'model' && !data.text?.trim()) ? 'waiting' : 'ready';
}

// Planning (including Assistant quotes) may skip only an intact, settled result.
export function determineNodeExecutionDecision(node: CanvasNode, rerun = false) {
  if (isBusyStatus(node.data.status)) return 'waiting';
  if (rerun || node.data.status !== 'completed' || !node.data.outputUrl?.trim() || isOutputStale(node.data)) return 'run';
  return 'reuse';
}

export function needsOutput(node: CanvasNode): boolean {
  // Only an explicit, version-bound confirmation may bypass an outdated preview.
  return outputState(node) !== 'ready';
}

// Intersect stale descendants with executable ancestors so sibling branches never get billed.
export function upstreamRerunIds(nodes: readonly CanvasNode[], edges: readonly CanvasEdge[], target: string,
  outdated: ReadonlyMap<string, string> = outdatedNodeReasons(nodes, edges)): string[] {
  if (!outdated.size) return [];
  let path: string[];
  try { path = computeExecutionWaves(nodes, edges, [target]).flat(); }
  catch { return []; } // Cyclic graphs cannot be scheduled.
  const seeds = path.filter(id => id !== target && outdated.get(id) === 'inputs');
  if (!seeds.length || replanBeforeRun(nodes, edges, target)) return [];
  const affected = new Set(downstreamNodeIds(edges, seeds));
  return path.filter(id => affected.has(id));
}

// null means a hard blocker; [] means an ordinary Run.
export function upstreamRunState(nodes: readonly CanvasNode[], edges: readonly CanvasEdge[], target: string, reserved?: ReadonlySet<string>): OutdatedInputs | null {
  const incoming = edges.filter(edge => edge.target === target);
  if (!incoming.length) return [];
  const byId = new Map(nodes.map(node => [node.id, node]));
  const versions = new Map<string, string>();
  for (const edge of incoming) {
    const node = byId.get(edge.source);
    if (!node || reserved?.has(node.id) || outputState(node) === 'waiting') return null;
    if (mediaHandles.has(edge.targetHandle ?? '') && !extractMediaUrl(node, edge.sourceHandle)) return null;
    if (isOutputStale(node.data) && node.data.outputUrl) versions.set(node.id, node.data.outputUrl);
  }
  // Node ordering is not part of the user's consent.
  return [...versions.keys()].sort().map(id => ({ id, outputUrl: versions.get(id)! }));
}