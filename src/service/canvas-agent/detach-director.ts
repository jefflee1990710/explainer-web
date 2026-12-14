import { canvasGroupSchema, type CanvasNode } from '@/model/canvas';
import type { CanvasAgentOp } from '@/model/canvas-agent';
import { groupOfNode, isDirectorGroupKind } from '@/service/canvas/core/groups';
import { downstreamNodeIds } from '@/service/canvas/core/stale-outputs';
import { directorBaseVars, directorHandles, directorRawOutput, isPlanDirectorNode, readDirectorPlan } from '@/service/canvas/directors/explainer-director';
import { applyCanvasAgentOps } from './apply-ops';
import { CANVAS_AGENT_MAX_ADDED_NODES, type CanvasAgentToolResult, type CanvasAgentWorkingGraph } from './working-graph';

// Never leave an expansion with empty prompt inputs or eligible for legacy director recovery.
export function directorDeletionError(g: CanvasAgentWorkingGraph, node: CanvasNode, deleting?: ReadonlySet<string>) {
  if (node.data.toolParams?.planStatus === 'planning') return 'Wait until planning finishes before deleting the Director.';
  const survivingMember = g.groups.some(group => isDirectorGroupKind(group.kind) &&
    (group.memberIds.includes(node.id) || node.id === `${group.id}-director`) &&
    group.memberIds.some(id => id !== node.id && !deleting?.has(id) && g.nodes.some(n => n.id === id)));
  if (survivingMember || g.edges.some(e => e.source === node.id && !deleting?.has(e.target))) {
    return 'Use detach_director to keep the existing work, or delete the entire expansion together.';
  }
}

export function detachDirector(g: CanvasAgentWorkingGraph, { nodeId }: { nodeId: string }): CanvasAgentToolResult {
  const director = g.nodes.find(n => n.id === nodeId);
  if (!director || !isPlanDirectorNode(director)) return { error: 'Choose an existing Explainer or Talking Head Director.' };
  const affected = new Set(downstreamNodeIds(g.edges, [nodeId]));
  if (g.nodes.some(n => affected.has(n.id) && (n.data.status === 'queued' || n.data.status === 'running' || n.data.toolParams?.planStatus === 'planning'))) {
    return { error: 'Wait until planning and downstream generation finish.' };
  }
  const plan = readDirectorPlan(director);
  if (!plan && director.data.toolParams?.plan != null) return { error: 'Invalid Director plan. No changes made.' };
  const handles = plan ? directorHandles(plan) : [];
  const outputs = g.edges.filter(e => e.source === nodeId);
  if (new Set(handles).size !== handles.length || outputs.some(e => !handles.includes(e.sourceHandle) || e.targetHandle !== 'prompt' ||
    !g.nodes.some(n => n.id === e.target && n.type === 'model' && n.id !== nodeId) ||
    g.edges.some(other => other !== e && other.target === e.target && other.targetHandle === 'prompt'))) {
    return { error: 'Cannot safely resolve every clip wire. Check the Director plan and prompt connections.' };
  }
  const topic = director.data.prompt;
  const count = handles.length + Number(Boolean(handles.length)) + Number(Boolean(topic?.trim()));
  if (g.addedNodes + count > CANVAS_AGENT_MAX_ADDED_NODES) return { error: `Detaching requires ${count} new nodes, exceeding this turn’s limit.` };

  // Prepare ordinary replayable operations off-graph. A failed replay must never remove the original.
  const ops: CanvasAgentOp[] = [{ kind: 'remove_node', nodeId }];
  const added: string[] = [];
  const { x, y } = director.position;
  function add(type: 'prompt' | 'settings', label: string, data: CanvasNode['data'], column: number, row: number) {
    const id = `${type}-${g.nextId()}`;
    ops.push({ kind: 'add_node', node: { id, type, position: { x: x + column * 400, y: y + row * 250 }, data: { ...data, label } } });
    added.push(id);
    return id;
  }
  const settingId = handles.length ? add('settings', 'Clip variables', { settings: { vars: directorBaseVars(director) } }, -1, 0) : undefined;
  const topicId = topic?.trim() ? add('prompt', 'Original topic / script', { text: topic }, -1, 2) : undefined;
  const topicSetting = g.edges.find(e => e.target === nodeId && e.targetHandle === 'settings');
  if (topicSetting && topicId) ops.push({ kind: 'add_edge', edge: { ...topicSetting, target: topicId } });
  const promptIds: Record<string, string> = {};
  for (const [index, handle] of handles.entries()) {
    const text = directorRawOutput(director, handle);
    if (text === undefined || !settingId) return { error: `Cannot resolve ${handle}.` };
    const id = add('prompt', handle, { text }, 0, index);
    promptIds[handle] = id;
    ops.push({ kind: 'add_edge', edge: { id: `${settingId}->${id}:settings`, source: settingId, sourceHandle: 'output', target: id, targetHandle: 'settings' } });
  }
  for (const edge of outputs) {
    ops.push({ kind: 'add_edge', edge: { ...edge, source: promptIds[edge.sourceHandle]!, sourceHandle: 'output' } });
  }
  const owner = groupOfNode(g.groups, nodeId);
  for (const group of g.groups) {
    // The user may have moved the Director out of the original frame group.
    const expansion = isDirectorGroupKind(group.kind) && (nodeId === `${group.id}-director` ||
      outputs.some(edge => group.memberIds.includes(edge.target)));
    if (group !== owner && !expansion) continue;
    const memberIds = group.memberIds.flatMap(id => id === nodeId ? added : [id]);
    // Custom groups keep their identity and are never backfilled from exp-xxxxxx videos on load.
    const kind = isDirectorGroupKind(group.kind) && !g.nodes.some(n => memberIds.includes(n.id) && isPlanDirectorNode(n)) ? 'custom' : group.kind;
    const next = { ...group, kind, memberIds };
    if (!canvasGroupSchema.safeParse(next).success) return { error: 'The detached group exceeds canvas limits.' };
    if (memberIds.length) ops.push({ kind: 'add_group', group: next });
  }
  const result = applyCanvasAgentOps({ nodes: g.nodes, edges: g.edges, groups: g.groups }, ops);
  if (result.skipped || added.includes(nodeId)) return { error: 'Could not apply all detached nodes and connections safely.' };
  g.nodes = result.graph.nodes;
  g.edges = result.graph.edges;
  g.groups = result.graph.groups ?? [];
  g.ops.push(...ops);
  g.addedNodes += added.length;
  return { ok: true, nodeId, promptIds, settingId, topicId, addedCount: added.length };
}
