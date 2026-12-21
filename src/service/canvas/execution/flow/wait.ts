import { isDeepStrictEqual } from 'node:util';
import { ObjectId } from 'mongodb';
import { canvasJobsCollection, canvasProjectsCollection } from '@/dao';
import type { CanvasProject } from '@/model/canvas';
import { findFlow, flowPath, flowWriteIds, runningFlows } from '@/service/canvas/core/active-flows';
import { upstreamRunState, type OutdatedInputs } from '@/service/canvas/core/upstream';
import { canvasMemberFilter } from '@/service/canvas/sharing/access';
import { busyUpstreamModelIds, pendingWrites, scheduledWriters } from './upstream';
import { wakeCanvasFlowsForUpstreamChange } from './wake';

type WaitInput = { clerkUserId: string; flowRunId: string; nodeId: string; outdatedInputs?: OutdatedInputs };

export function planWaitChange(project: CanvasProject, input: WaitInput) {
  const { nodeId, outdatedInputs } = input;
  const current = findFlow(project, input.flowRunId);
  const node = project.nodes.find(n => n.id === nodeId);
  if (!current || current.status !== 'running' || current.aborted || current.assistantApproval ||
      (current.runnerUserId ?? project.clerkUserId) !== input.clerkUserId ||
      !node || node.type !== 'model' || node.data.status === 'running' ||
      (node.data.status === 'queued' && node.data.lastJobId) || !pendingWrites(current).has(nodeId)) return;

  const runs = runningFlows(project);
  if (runs.some(run => run !== current && flowWriteIds(run).includes(nodeId))) return;
  const reserved = scheduledWriters(runs);
  if (!busyUpstreamModelIds(project.nodes, project.edges, nodeId, runs).length) return;
  const run = { ...current, requestRevision: (current.requestRevision ?? 0) + 1, updatedAt: new Date(),
    outdatedApprovals: (current.outdatedApprovals ?? []).filter(entry => entry.nodeId !== nodeId) };
  if (outdatedInputs !== undefined) {
    const versions = upstreamRunState(project.nodes, project.edges, nodeId, reserved);
    if (!versions?.length || !isDeepStrictEqual(versions, outdatedInputs)) return;
    run.outdatedApprovals.push({ nodeId, inputs: [...versions] });
  } else {
    // Preserve wave indices and the other branches' job receipts.
    run.waves = current.waves.map(wave => wave.filter(id => id !== nodeId));
    run.requestedNodeIds = current.requestedNodeIds?.filter(id => id !== nodeId) ?? [];
    run.rerunNodeIds = current.rerunNodeIds?.filter(id => id !== nodeId) ?? [];
    if (!pendingWrites(run).size && !run.activeWaveJobIds.length) {
      run.status = 'stopped';
      run.aborted = true;
    }
  }
  // Polling can project a never-run step as queued. Publish an explicit status on release.
  const release = node.data.status === 'queued' ? (node.data.outputUrl?.trim() ? 'completed' : 'idle')
    : node.data.status === undefined ? 'idle' : undefined;
  return { run, release: outdatedInputs === undefined ? release : undefined };
}

export async function resolveCanvasWait(input: WaitInput & { canvasId: string }) {
  const conflict = { ok: false as const, error: '等待狀態或上游版本已變更，請重新整理後再試。' };
  if (typeof input.canvasId !== 'string' || !ObjectId.isValid(input.canvasId) || typeof input.nodeId !== 'string' ||
      typeof input.flowRunId !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(input.flowRunId)) return conflict;
  const projects = await canvasProjectsCollection();
  const filter = { _id: new ObjectId(input.canvasId), ...canvasMemberFilter(input.clerkUserId) };
  const project = await projects.findOne(filter);
  if (!project) return conflict;
  const change = planWaitChange(project, input);
  const current = findFlow(project, input.flowRunId);
  if (!change || !current || (current.stepLockUntil && current.stepLockUntil > new Date())) return conflict;
  const jobs = await canvasJobsCollection();
  if (await jobs.findOne({ canvasId: project._id, nodeId: input.nodeId,
    $or: [{ flowRunId: input.flowRunId }, { status: { $in: ['queued', 'running'] } }] }, { projection: { _id: 1 } })) return conflict;
  // CAS against both the graph and reservations. A concurrent claim changes nodes or the lease.
  const result = await projects.updateOne({ ...filter, nodes: project.nodes, edges: project.edges,
    activeFlowRun: project.activeFlowRun ?? { $exists: false }, parallelFlowRuns: project.parallelFlowRuns ?? { $exists: false },
  }, { $set: { [flowPath(input.flowRunId)]: change.run, updatedAt: change.run.updatedAt,
    ...(change.release ? { 'nodes.$[target].data.status': change.release } : {}) } },
  change.release ? { arrayFilters: [{ 'target.id': input.nodeId }] } : {});
  if (result.modifiedCount !== 1) return conflict;
  // Consent or cancellation can unblock a parked task without a job completing.
  await wakeCanvasFlowsForUpstreamChange(project, [input.nodeId]).catch(error => console.warn('Canvas wait wake failed', error));
  return { ok: true as const };
}
