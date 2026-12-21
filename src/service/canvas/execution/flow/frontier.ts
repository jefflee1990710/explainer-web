import type { CanvasFlowRunState, CanvasProject } from '@/model/canvas';
import { runningFlows } from '@/service/canvas/core/active-flows';
import { determineNodeExecutionDecision } from '@/service/canvas/core/upstream';
import { confirmedInputs, isBusyStatus, needsOutput, scheduledWriters } from './upstream';

// Plan against one graph snapshot. No job reads, mutations or billing here.
export function planFrontier(project: CanvasProject, run: CanvasFlowRunState,
  pending: ReadonlySet<string>, failed: ReadonlySet<string>, active: ReadonlyMap<string, string>, deferred: ReadonlySet<string>) {
  const byId = new Map(project.nodes.map(node => [node.id, node]));
  const watched = new Set(run.waitForNodeIds);
  const reserved = scheduledWriters(runningFlows(project).filter(other => other.flowRunId !== run.flowRunId));
  // A tracked external job can finish before its replacement URL is published.
  for (const id of pending) if (!watched.has(id) || active.has(id)) reserved.add(id);
  const approved = new Map<string, Set<string>>();
  if (!run.assistantApproval) for (const { nodeId, inputs } of run.outdatedApprovals ?? []) {
    const versions = confirmedInputs(project.nodes, project.edges, nodeId, reserved, inputs);
    if (versions) approved.set(nodeId, new Set(versions.map(input => input.id)));
  }

  const needed = new Set<string>();
  const waiting = new Set<string>();
  let blocked = false;
  for (const { source, target } of project.edges) {
    if (!pending.has(target) || watched.has(target) || active.has(target) || !byId.has(target)) continue;
    if (approved.get(target)?.has(source)) continue;
    needed.add(source);
    const node = byId.get(source);
    if (reserved.has(source)) waiting.add(target);
    else if (!node || failed.has(source) || needsOutput(node)) {
      waiting.add(target);
      if (!isBusyStatus(node?.data.status)) blocked = true;
    }
  }

  const runnable: string[] = [];
  const reusable: string[] = [];
  for (const id of pending) {
    if (watched.has(id) && !needed.has(id)) {
      reusable.push(id);
      continue;
    }
    if (active.has(id) || deferred.has(id) || waiting.has(id)) continue;
    const node = byId.get(id);
    if (watched.has(id)) {
      // An observer never becomes a paid job, even after rewiring or a failed producer.
      if (node && !reserved.has(id) && !needsOutput(node)) reusable.push(id);
      else if (isBusyStatus(node?.data.status) && node?.data.lastJobId) runnable.push(id);
    } else if (node && determineNodeExecutionDecision(node, run.rerunAll || run.rerunNodeIds?.includes(id)) === 'reuse') {
      reusable.push(id);
    } else runnable.push(id);
  }
  return { runnable, reusable, blocked };
}

// Active jobs still need polling. With no jobs, events are primary and the timer is a safety net.
export function frontierPoll(activeCount: number, blocked: boolean, waveIndex: number) {
  if (activeCount) return { stage: `wave_${waveIndex + 1}_running`, delayMs: 3_000 };
  return blocked ? { stage: 'blocked', delayMs: 60_000 } : { stage: 'waiting', delayMs: 15_000 };
}
