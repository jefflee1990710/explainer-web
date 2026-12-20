import type { CanvasEdge, CanvasNode } from '@/model/canvas';
import { isExplainerPlannerNode } from '@/service/canvas/directors/explainer-planner';
import { isScroDirectorNode } from '@/service/canvas/directors/scro-director';
import { isOutputStale } from './stale-outputs';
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

export function needsOutput(node: CanvasNode): boolean {
  return outputState(node) !== 'ready';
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

export function confirmedOutdated(node: CanvasNode, versions?: OutdatedInputs): boolean {
  return outputState(node) === 'outdated' && !!versions?.some(v => v.id === node.id && v.outputUrl === node.data.outputUrl);
}
