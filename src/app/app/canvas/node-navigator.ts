import type { CanvasGroup, CanvasNode, CanvasNodeStatus } from '@/model/canvas';
import { isExplainerPlannerNode } from '@/service/canvas/directors/explainer-planner';
import { isScroDirectorNode } from '@/service/canvas/directors/scro-director';
import { frameNodeId } from './groups/group-frames';

import { canvasDisplayStatus, canvasIssue } from '@/service/canvas/core/execution-issue';
import type { WaitMap } from '@/service/canvas/core/execution-monitor';

export type NodeStatus = CanvasNodeStatus | 'outdated' | 'waiting' | 'attention';
export type NodeFilter = NodeStatus | 'all';
export const statusColors: Partial<Record<NodeStatus, string>> = {
  running: '#a3e635', queued: '#60a5fa', failed: '#fb7185', outdated: '#fb923c',
  waiting: '#c4b5fd', attention: '#fcd34d',
};
const order = ['attention', 'running', 'queued', 'waiting', 'failed', 'outdated', 'completed', 'idle'];
export type NodeIndex = ReturnType<typeof buildNavigator>;
export type NodeRow = NodeIndex['rows'][number];

export function buildNavigator(nodes: readonly CanvasNode[], groups: readonly CanvasGroup[], models: ReadonlyMap<string, string>,
  outdated: { has(id: string): boolean }, recovering: ReadonlySet<string>, waits?: WaitMap) {
  const membership = new Map<string, CanvasGroup>();
  for (const group of groups) for (const id of group.memberIds) membership.set(id, group);
  const statuses = new Map<string, NodeStatus>();
  const counts = { attention: 0, waiting: 0, running: 0, queued: 0, failed: 0, outdated: 0, completed: 0, idle: 0 };
  const rows = nodes.map(node => {
    const { id, data } = node;
    // A reservation supersedes the previous result but is not a submitted job.
    const wait = waits?.get(id);
    const status: NodeStatus = canvasDisplayStatus(data.status, wait, outdated.has(id), recovering.has(id));
    const issue = status === 'failed' ? canvasIssue(data) : undefined;
    counts[status]++;
    statuses.set(id, status);
    const group = membership.get(id);
    const model = models.get(data.modelId ?? '') || data.modelId;
    const name = data.label?.trim() || data.fileName || (model ? `${model} · ${id.slice(-6)}` : id);
    const retry = !!issue?.retryable && node.type === 'model' && !isExplainerPlannerNode(node) && !isScroDirectorNode(node);
    return { id, name, model, modelId: data.modelId, group, status, retry, issue,
      search: [name, id, model, data.modelId, group?.title, data.prompt, node.type === 'prompt' && data.text].filter(Boolean).join(' ').toLowerCase() };
  }).sort((a,b) => order.indexOf(a.status) - order.indexOf(b.status));
  // A collapsed group has only one visible rectangle on the minimap.
  for (const row of rows) if (row.group?.collapsed) {
    const frame = frameNodeId(row.group.id);
    if (!statuses.has(frame)) statuses.set(frame, row.status);
  }
  const byId = new Map(rows.map(row => [row.id, row]));
  return { rows, counts, statuses, byId, waits, running: rows.filter(row => row.status === 'running') };
}

export function searchNodes(rows: NodeRow[], filter: NodeFilter, query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/);
  return rows.filter(row => (filter === 'all' || row.status === filter) && terms.every(term => row.search.includes(term)));
}
