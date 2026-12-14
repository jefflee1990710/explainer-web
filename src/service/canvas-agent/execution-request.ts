// Agent tools only describe intent; the authenticated UI confirmation owns execution.
import { z } from 'zod';
import type { CanvasAgentWorkingGraph } from './working-graph';
import { describeNode } from './working-graph';
import { DIRECTOR_ERROR, hasDirectorIntent } from './director-policy';
export const executionRequestSchema = z.object({ nodeIds: z.array(z.string().min(1)).min(1).max(200), mode: z.enum(['run', 'rerun']) });
export function requestExecution(g: CanvasAgentWorkingGraph, input: z.infer<typeof executionRequestSchema>) {
  const nodeIds = [...new Set(input.nodeIds)];
  for (const id of nodeIds) {
    const node = g.nodes.find(n => n.id === id);
    if (!node || node.type !== 'model') return { error: `Not an executable node: ${id}` };
    if (hasDirectorIntent(node.data)) return { error: DIRECTOR_ERROR };
    if (node.data.status === 'queued' || node.data.status === 'running') return { error: `Node is busy: ${id}` };
  }
  if (g.executionRequest) return { error: 'One execution request per turn. Wait for UI confirmation.' };
  g.executionRequest = { nodeIds, mode: input.mode };
  return { confirmationRequired: true, nodeIds, mode: input.mode, note: 'Nothing has run. The server will validate and show a price/scope confirmation after graph edits are saved. Only the user confirmation button can execute.' };
}
export function executionStatus(g: CanvasAgentWorkingGraph, input: { nodeIds?: string[] }) {
  const ids = input.nodeIds ? new Set(input.nodeIds) : undefined;
  if (ids && [...ids].some(id => !g.nodes.some(n => n.id === id))) return { error: 'Unknown node id' };
  return { nodes: g.nodes.filter(n => !ids || ids.has(n.id)).map(n => describeNode(g, n, true)) };
}
