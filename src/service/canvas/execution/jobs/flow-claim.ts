import type { Filter } from 'mongodb';
import type { CanvasFlowRunState, CanvasProject } from '@/model/canvas';
import { flowPath } from '@/service/canvas/core/active-flows';

export type ApprovedGraph = Pick<CanvasProject, 'nodes' | 'edges'> & {
  approval: NonNullable<CanvasFlowRunState['assistantApproval']>;
};

// Recompute reservations in the update itself: another flow can start after preflight.
export function nodeClaimFilter(nodeId: string, clerkUserId: string, flowRunId?: string, graph?: ApprovedGraph): Filter<CanvasProject> {
  const id = { $literal: nodeId };
  const runs = { $concatArrays: [
    ['$activeFlowRun'],
    { $map: { input: { $objectToArray: { $ifNull: ['$parallelFlowRuns', {}] } }, as: 'pair', in: '$$pair.v' } },
  ] };
  // Mirror flowWriteIds: a flow watching a busy upstream node does not own it.
  const writers = { $filter: { input: runs, as: 'run', cond: { $and: [
    { $eq: ['$$run.status', 'running'] }, { $ne: ['$$run.aborted', true] },
    // Manual retries release a failed dependency without expanding an approved quote.
    ...(flowRunId ? [] : [{ $or: [
      { $ne: [{ $ifNull: ['$$run.assistantApproval', null] }, null] },
      { $not: [{ $in: [id, { $ifNull: ['$$run.failedNodeIds', []] }] }] },
    ] }]),
    { $or: [
      { $in: [id, { $ifNull: ['$$run.requestedNodeIds', []] }] },
      { $and: [
        { $not: [{ $in: [id, { $ifNull: ['$$run.waitForNodeIds', []] }] }] },
        { $anyElementTrue: [{ $map: { input: { $ifNull: ['$$run.waves', []] }, as: 'wave', in: { $in: [id, '$$wave'] } } }] },
      ] },
    ] },
  ] } } };
  const path = flowRunId && flowPath(flowRunId);
  return {
    'outputLocks.nodeId': { $ne: nodeId },
    nodes: { $elemMatch: { id: nodeId, $or: [
      { 'data.status': { $nin: ['queued', 'running'] } },
      { 'data.status': 'queued', 'data.lastJobId': { $exists: false } },
    ] } },
    ...(path ? {
      [`${path}.flowRunId`]: flowRunId,
      [`${path}.assistantApproval`]: graph?.approval ?? { $exists: false },
      $and: [{ $or: [{ [`${path}.runnerUserId`]: clerkUserId }, { [`${path}.runnerUserId`]: { $exists: false }, clerkUserId }] }],
    } : {}),
    ...(graph ? { edges: graph.edges } : {}),
    $expr: { $and: [
      { $eq: [{ $map: { input: writers, as: 'writer', in: '$$writer.flowRunId' } }, { $literal: flowRunId ? [flowRunId] : [] }] },
      ...(graph ? [{ $eq: ['$nodes', { $literal: graph.nodes }] }] : []),
    ] },
  };
}
