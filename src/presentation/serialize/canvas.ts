// Public JSON-safe DTO serializers for Canvas projects, jobs, and active flow runs.

import type {
  CanvasFlowRunState,
  CanvasJob,
  CanvasProject,
  CanvasProjectListItem,
} from "@/model/canvas";
import type {
  CanvasFlowRunDto,
  CanvasJobDto,
  CanvasProjectDto,
  CanvasProjectSummaryDto,
} from "@/model/canvas-dto";
import { currentFlow, flowWriteIds, runningFlows } from '@/service/canvas/core/active-flows';
import { canvasGroupsForProject } from "@/service/canvas/core/groups";
import { failOrphanBusyNodes, UPSTREAM_FAILED_ERROR } from "@/service/canvas/core/orphan-busy";
import { canvasIssue, canvasIssueKey, serializeCanvasIssue } from '@/service/canvas/core/execution-issue';

// Older quotes may contain provider text copied from preflight checks.
export function serializeCanvasQuote(quote: import('@/model/canvas-agent').CanvasAgentExecutionQuote) {
  return { ...quote, blockers: quote.blockers.map(lastError => canvasIssueKey({ lastError })) };
}

export function safeCanvasAgentMessage(message: import('@/model/canvas-agent').CanvasAgentMessageDto) {
  return message.executionQuote ? { ...message, executionQuote: serializeCanvasQuote(message.executionQuote) } : message;
}

// Preserve the upstream recovery sentinel, but never forward a provider diagnostic.
export function serializeCanvasNodes(nodes: CanvasProject['nodes']) {
  return nodes.map(node => {
    const data = node.data;
    if (!data.lastError || data.lastError === UPSTREAM_FAILED_ERROR) return node;
    return { ...node, data: { ...data, lastError: canvasIssueKey(data) } };
  });
}

// Converts persisted flow run state into a compact client DTO.
export function serializeCanvasFlowRun(
  run: Pick<
    CanvasFlowRunState,
    "flowRunId" | "status" | "currentWave" | "totalWaves" | "failedNodeIds" | "error"
  > & Partial<CanvasFlowRunState>,
  viewerUserId?: string,
): CanvasFlowRunDto {
  const nodeIds = run.waves && flowWriteIds({ ...run, waves: run.waves });
  const done = new Set([...(run.waves?.slice(0, run.waveIndex ?? 0).flat() ?? []), ...(run.settledNodeIds ?? []), ...run.failedNodeIds, ...(run.blockedNodeIds ?? [])]);
  return {
    ...(nodeIds ? { nodeIds } : {}),
    ...(nodeIds && run.status === 'running' ? {
      pendingNodeIds: nodeIds.filter(id => !done.has(id)),
      canResolveWait: !run.assistantApproval && !!viewerUserId && (!run.runnerUserId || run.runnerUserId === viewerUserId),
      ...(run.outdatedApprovals?.length ? { outdatedApprovals: run.outdatedApprovals } : {}),
    } : {}),
    flowRunId: run.flowRunId,
    status: run.status,
    currentWave: run.currentWave,
    totalWaves: run.totalWaves,
    failedNodeIds: run.failedNodeIds ?? [],
    ...(run.blockedNodeIds?.length ? { blockedNodeIds: run.blockedNodeIds } : {}),
    ...(run.creditBlocked ? { creditBlocked: true } : {}),
    ...(run.error ? { error: canvasIssueKey({ lastError: run.error }) } : {}),
  };
}

// Serializes a MongoDB CanvasProject into a plain JSON-safe DTO for Client Components.
export function serializeCanvasProject(project: CanvasProject, viewerUserId?: string): CanvasProjectDto {
  const runs = runningFlows(project);
  const activeFlowRuns = runs.map(run => serializeCanvasFlowRun(run, viewerUserId));
  const latest = currentFlow(project, runs);
  const current = activeFlowRuns[0] ?? (latest && serializeCanvasFlowRun(latest));
  return {
    id: project._id.toHexString(),
    role: viewerUserId && viewerUserId !== project.clerkUserId ? "editor" : "owner",
    title: project.title,
    ...(project.thumbnailUrl ? { thumbnailUrl: project.thumbnailUrl } : {}),
    viewport: project.viewport,
    nodes: serializeCanvasNodes(failOrphanBusyNodes(project.nodes, activeFlowRuns.length > 0)),
    edges: project.edges,
    groups: canvasGroupsForProject(project.nodes, project.groups),
    ...(project.agentUndo && !project.agentUndo.threadId && (project.agentUndo.userId ?? project.clerkUserId) === (viewerUserId ?? project.clerkUserId)
      ? { agentUndoId: project.agentUndo.messageId } : {}),
    activeFlowRuns,
    ...(current ? { activeFlowRun: current } : {}),
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

// Serializes a CanvasProject into a lightweight list item for the project switcher dropdown.
export function serializeCanvasProjectSummary(
  project: CanvasProject | CanvasProjectListItem,
  viewerUserId?: string,
): CanvasProjectSummaryDto {
  const isOwner = !viewerUserId || viewerUserId === project.clerkUserId;
  return {
    id: project._id.toHexString(),
    role: isOwner ? "owner" : "editor",
    title: project.title,
    ...(project.thumbnailUrl ? { thumbnailUrl: project.thumbnailUrl } : {}),
    nodeCount: 'nodeCount' in project ? project.nodeCount : project.nodes.length,
    ...(isOwner && project.folderId ? { folderId: project.folderId.toHexString() } : {}),
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

// Serializes a MongoDB CanvasJob into a plain JSON-safe DTO for Server Actions.
export function serializeCanvasJob(job: CanvasJob): CanvasJobDto & { issue?: ReturnType<typeof canvasIssue> } {
  const issue = job.status === 'failed' ? canvasIssue({ ...job, lastError: job.error, lastJobId: job._id.toHexString(), lastCostUsd: job.chargedUsd }, job.refundedUsd) : undefined;
  return {
    id: job._id.toHexString(),
    canvasId: job.canvasId.toHexString(),
    nodeId: job.nodeId,
    ...(job.flowRunId ? { flowRunId: job.flowRunId } : {}),
    provider: job.provider,
    modelId: job.modelId,
    providerModelId: job.providerModelId,
    ...(job.presetId ? { presetId: job.presetId } : {}),
    status: job.status,
    ...(job.provider !== 'higgsfield' && job.externalJobId ? { externalJobId: job.externalJobId } : {}),
    ...(job.outputNodePatch?.klingDraft ? { klingDraft: job.outputNodePatch.klingDraft } : {}),
    chargedUsd: job.chargedUsd,
    ...(job.status === 'failed' && job.refundedUsd !== undefined ? { refundedUsd: job.refundedUsd } : {}),
    ...(issue ? { issue, error: serializeCanvasIssue(issue) } : {}),
    ...(job.outputUrl ? { outputUrl: job.outputUrl } : {}),
    ...(job.outputKind ? { outputKind: job.outputKind } : {}),
    ...(job.motionArtwork ? { motionArtwork: job.motionArtwork } : {}),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}
