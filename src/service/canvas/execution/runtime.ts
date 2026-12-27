// Domain runtime orchestration for Canvas node execution, multi-wave flows,
// and dual-mode client polling (Vast worker queue vs. local in-process dev).

import { ObjectId } from "mongodb";
import type { CanvasAgentGraph } from "@/model/canvas-agent";
import { commitGraphEdit, editorGraphSchema } from "@/service/canvas/use-cases/graph-edit";
import { graphDelta } from "@/service/canvas-agent/reconcile";
import { currentFlow, runningFlows } from '../core/active-flows';
import { planAffectedRun } from "@/service/canvas/core/affected-run";
import { canvasMemberFilter } from "@/service/canvas/sharing/access";
import {
  canvasJobsCollection,
  canvasProjectsCollection,
} from "@/dao";
import type {
  CanvasEdge,
  CanvasFlowRunState,
  CanvasJob,
  CanvasNode,
  CanvasProject,
  CanvasViewport,
} from "@/model/canvas";
import {
  type PollCanvasJobsResult,
  type SubmitCanvasNodeJobErrorCode,
  pollCanvasJobs,
  submitCanvasNodeJob,
} from "@/service/canvas/execution/executor";
import { readUserCreditUsd } from "@/service/canvas/execution/job-ledger";
import {
  healFinishedCanvasRuns,
  saveCanvasProject,
} from "@/service/canvas/use-cases/projects";
import {
  executeCanvasFlowTask,
  startCanvasFlowRun,
  startCanvasNodeAfterUpstream,
} from "@/service/canvas/execution/worker-runner";
import { shouldUseWorkerQueueOnly } from "@/service/worker/task-queue";

export { readUserCreditUsd };

export type RunCanvasNodeRuntimeInput = {
  outdatedInputs?: import('@/service/canvas/core/upstream').OutdatedInputs;
  finalizeDraft?: { jobId: string; confirmedUsd: number };
  clerkUserId: string;
  canvasId: string;
  nodeId: string;
  flowRunId?: string;
  before?: CanvasAgentGraph;
  nodes?: CanvasNode[];
  edges?: CanvasEdge[];
  viewport?: CanvasViewport;
};

export type RunCanvasNodeRuntimeResult =
  | {
      ok: true;
      job: CanvasJob;
      creditUsd: number;
    }
  | {
      ok: true;
      waitingForUpstream: true;
      activeFlowRun: CanvasFlowRunState;
      creditUsd: number;
    }
  | {
      ok: false;
      code: SubmitCanvasNodeJobErrorCode;
      error: string;
      creditUsd?: number;
      requiredUsd?: number;
      availableUsd?: number;
      missingRequiredFields?: string[];
      missingUpstreamNodeIds?: string[];
      job?: CanvasJob;
    };

export type CanvasRuntimeDeps = {
  saveCanvasProject: typeof saveCanvasProject;
  commitGraphEdit: typeof commitGraphEdit;
  startCanvasNodeAfterUpstream: typeof startCanvasNodeAfterUpstream;
  submitCanvasNodeJob: typeof submitCanvasNodeJob;
  pollCanvasJobs: typeof pollCanvasJobs;
  startCanvasFlowRun: typeof startCanvasFlowRun;
  executeCanvasFlowTask: typeof executeCanvasFlowTask;
  healFinishedCanvasRuns: typeof healFinishedCanvasRuns;
  shouldUseWorkerQueueOnly: typeof shouldUseWorkerQueueOnly;
  readUserCreditUsd: (clerkUserId: string) => Promise<number>;
  findJobsByIds: (
    canvasId: ObjectId,
    clerkUserId: string,
    jobIds: ObjectId[],
  ) => Promise<CanvasJob[]>;
  findCanvasProject: (
    canvasId: ObjectId,
    clerkUserId: string,
  ) => Promise<CanvasProject | null>;
};

function resolveRuntimeDeps(overrides?: Partial<CanvasRuntimeDeps>): CanvasRuntimeDeps {
  const defaults: CanvasRuntimeDeps = {
    saveCanvasProject,
    commitGraphEdit,
    startCanvasNodeAfterUpstream,
    submitCanvasNodeJob,
    pollCanvasJobs,
    startCanvasFlowRun,
    executeCanvasFlowTask,
    healFinishedCanvasRuns,
    shouldUseWorkerQueueOnly,
    readUserCreditUsd,
    findJobsByIds: async (canvasId, clerkUserId, jobIds) => {
      if (jobIds.length === 0) return [];
      const projects = await canvasProjectsCollection();
      if (!await projects.findOne({ _id: canvasId, ...canvasMemberFilter(clerkUserId) })) return [];
      const col = await canvasJobsCollection();
      return col
        .find({ _id: { $in: jobIds }, canvasId })
        .toArray();
    },
    findCanvasProject: async (canvasId, clerkUserId) => {
      const col = await canvasProjectsCollection();
      return col.findOne({ _id: canvasId, ...canvasMemberFilter(clerkUserId) });
    },
  };
  return overrides ? { ...defaults, ...overrides } : defaults;
}

// Save pending edits, then wait for current wired outputs or queue the node job.
export async function runCanvasNodeWithPreSave(
  input: RunCanvasNodeRuntimeInput,
  deps?: Partial<CanvasRuntimeDeps>,
): Promise<RunCanvasNodeRuntimeResult> {
  const resolved = resolveRuntimeDeps(deps);

  if (
    input.nodes !== undefined ||
    input.edges !== undefined ||
    input.viewport !== undefined
  ) {
    if (!ObjectId.isValid(input.canvasId)) return { ok: false, code: "NOT_FOUND", error: "找不到畫布專案" };
    const project = await resolved.findCanvasProject(new ObjectId(input.canvasId), input.clerkUserId);
    // Apply intent against the acknowledged baseline while retaining concurrent edits.
    const shared = Boolean(project?.editorUserIds?.length || (project && project.clerkUserId !== input.clerkUserId));
    if (shared && !input.before) return { ok: false, code: "INVALID_INPUTS", error: "共享畫布請先重新整理並儲存變更，再執行" };
    const based = input.before ? await resolved.commitGraphEdit(input.clerkUserId, input.canvasId, {
      delta: graphDelta(editorGraphSchema.parse(input.before), editorGraphSchema.parse({
        nodes: input.nodes ?? input.before.nodes, edges: input.edges ?? input.before.edges, groups: input.before.groups,
      })),
    }) : undefined;
    if (based?.conflicts) return { ok: false, code: "INVALID_INPUTS", error: "畫布已由其他編輯者變更，請確認最新內容後再執行" };
    const saved = input.before ? based?.project : await resolved.saveCanvasProject(input.clerkUserId, input.canvasId, {
      ...(input.nodes !== undefined ? { nodes: input.nodes } : {}),
      ...(input.edges !== undefined ? { edges: input.edges } : {}),
      ...(input.viewport !== undefined ? { viewport: input.viewport } : {}),
    });
    if (!saved) {
      return { ok: false, code: "NOT_FOUND", error: "找不到畫布專案" };
    }
  }

  const request = { clerkUserId: input.clerkUserId, canvasId: input.canvasId, nodeId: input.nodeId };
  // Explicit reuse is a one-shot request, never a deferred flow or automatic retry.
  if (!input.flowRunId && input.finalizeDraft === undefined && Array.isArray(input.outdatedInputs) && input.outdatedInputs.length) {
    return resolved.submitCanvasNodeJob({ ...request, outdatedInputs: input.outdatedInputs, queueToWorker: true });
  }
  const submit = () => resolved.submitCanvasNodeJob({
    ...request,
    flowRunId: input.flowRunId,
    ...(input.finalizeDraft !== undefined ? { finalizeDraft: input.finalizeDraft } : {}),
    queueToWorker: true,
  });
  // A draft uses frozen inputs, and flow workers already manage their own waits.
  if (input.finalizeDraft !== undefined || input.flowRunId) return submit();

  const waitForInputs = async (): Promise<RunCanvasNodeRuntimeResult | null> => {
    const waiting = await resolved.startCanvasNodeAfterUpstream(request);
    if (!waiting) return null;
    if (!waiting.ok) return { ok: false, code: "INVALID_INPUTS", error: waiting.error };
    return {
      ok: true,
      waitingForUpstream: true,
      activeFlowRun: waiting.activeFlowRun,
      creditUsd: await resolved.readUserCreditUsd(input.clerkUserId),
    };
  };
  const waiting = await waitForInputs();
  if (waiting) return waiting;
  const result = await submit();
  if (!result.ok && result.upstreamPending) {
    // The upstream changed between the two reads, before any job was created.
    return (await waitForInputs()) ?? submit();
  }
  return result;
}

// Reads settled jobs from MongoDB in worker-queue mode, or actively polls providers in local dev.
export async function pollCanvasJobsForClient(
  input: {
    clerkUserId: string;
    canvasId: string;
    jobIds: string[];
  },
  deps?: Partial<CanvasRuntimeDeps>,
): Promise<PollCanvasJobsResult> {
  const resolved = resolveRuntimeDeps(deps);

  if (resolved.shouldUseWorkerQueueOnly() && ObjectId.isValid(input.canvasId)) {
    const uniqueIds = input.jobIds
      .map((id) => id.trim())
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));
    const [jobs, creditUsd] = await Promise.all([
      resolved.findJobsByIds(new ObjectId(input.canvasId), input.clerkUserId, uniqueIds),
      resolved.readUserCreditUsd(input.clerkUserId),
    ]);
    return { jobs, creditUsd };
  }

  return resolved.pollCanvasJobs({
    clerkUserId: input.clerkUserId,
    canvasId: input.canvasId,
    jobIds: input.jobIds,
  });
}

// Saves pending graph edits and starts a multi-wave flow run.
export async function runCanvasFlowWithPreSave(
  input: {
    clerkUserId: string;
    canvasId: string;
    before?: CanvasAgentGraph;
  nodes?: CanvasNode[];
    edges?: CanvasEdge[];
    viewport?: CanvasViewport;
    nodeIds?: string[];
    rerunNodeIds?: string[];
    rerunAll?: boolean;
    affectedOnly?: boolean;
  },
  deps?: Partial<CanvasRuntimeDeps>,
): Promise<
  | { ok: true; activeFlowRun: CanvasFlowRunState; creditUsd: number }
  | { ok: false; code?: SubmitCanvasNodeJobErrorCode; error: string; budgetIssue?: import('@/model/canvas-budget').CanvasBudgetIssue }
> {
  const resolved = resolveRuntimeDeps(deps);

  if (
    input.nodes !== undefined ||
    input.edges !== undefined ||
    input.viewport !== undefined
  ) {
    if (!ObjectId.isValid(input.canvasId)) return { ok: false, code: "NOT_FOUND", error: "找不到畫布專案" };
    const project = await resolved.findCanvasProject(new ObjectId(input.canvasId), input.clerkUserId);
    // Apply intent against the acknowledged baseline while retaining concurrent edits.
    const shared = Boolean(project?.editorUserIds?.length || (project && project.clerkUserId !== input.clerkUserId));
    if (shared && !input.before) return { ok: false, code: "INVALID_INPUTS", error: "共享畫布請先重新整理並儲存變更，再執行" };
    const based = input.before ? await resolved.commitGraphEdit(input.clerkUserId, input.canvasId, {
      delta: graphDelta(editorGraphSchema.parse(input.before), editorGraphSchema.parse({
        nodes: input.nodes ?? input.before.nodes, edges: input.edges ?? input.before.edges, groups: input.before.groups,
      })),
    }) : undefined;
    if (based?.conflicts) return { ok: false, code: "INVALID_INPUTS", error: "畫布已由其他編輯者變更，請確認最新內容後再執行" };
    const saved = input.before ? based?.project : await resolved.saveCanvasProject(input.clerkUserId, input.canvasId, {
      ...(input.nodes !== undefined ? { nodes: input.nodes } : {}),
      ...(input.edges !== undefined ? { edges: input.edges } : {}),
      ...(input.viewport !== undefined ? { viewport: input.viewport } : {}),
    });
    if (!saved) return { ok: false, error: "找不到畫布專案" };
  }

  let scope: { nodeIds?: string[]; rerunNodeIds?: string[]; rerunAll?: boolean } = {
    ...(input.nodeIds ? { nodeIds: input.nodeIds } : {}),
    ...(input.rerunNodeIds ? { rerunNodeIds: input.rerunNodeIds } : {}),
    ...(input.rerunAll ? { rerunAll: true } : {}),
  };
  if (input.affectedOnly) {
    if (!ObjectId.isValid(input.canvasId)) return { ok: false, code: "NOT_FOUND", error: "找不到畫布專案" };
    // Recompute from persisted edits, including concurrent changes merged during presave.
    const project = await resolved.findCanvasProject(new ObjectId(input.canvasId), input.clerkUserId);
    if (!project) return { ok: false, code: "NOT_FOUND", error: "找不到畫布專案" };
    let plan: ReturnType<typeof planAffectedRun>;
    try {
      plan = planAffectedRun(project.nodes, project.edges);
    } catch {
      return { ok: false, code: "INVALID_INPUTS", error: "無法規劃受影響節點，請檢查畫布是否有循環連線，並重新預覽後再執行" };
    }
    if (plan.blockedNodeIds.length > 0) {
      return { ok: false, code: "INVALID_INPUTS", error: "受影響節點遭到阻擋，請等待執行中的節點完成，或重新規劃導演節點後再預覽執行" };
    }
    if (plan.nodeIds.length === 0) {
      return { ok: false, code: "INVALID_INPUTS", error: "目前沒有需要更新的受影響節點" };
    }
    // Confirmation is a spending ceiling: never silently expand the paid work.
    const confirmed = new Set(input.nodeIds ?? []);
    if (plan.nodeIds.some((nodeId) => !confirmed.has(nodeId))) {
      return { ok: false, code: "INVALID_INPUTS", error: "受影響的執行範圍已變更，請重新預覽並確認後再執行" };
    }
    scope = { nodeIds: plan.nodeIds, rerunNodeIds: plan.rerunNodeIds };
  }

  const started = await resolved.startCanvasFlowRun({
    clerkUserId: input.clerkUserId,
    canvasId: input.canvasId,
    ...scope,
  });
  if (!started.ok) return started;

  const creditUsd = await resolved.readUserCreditUsd(input.clerkUserId);
  return {
    ok: true,
    activeFlowRun: started.activeFlowRun,
    creditUsd,
  };
}

// Polls flow progress, stepping waves in-process when no external Vast worker is configured.
export async function pollCanvasFlowForClient(
  input: {
    clerkUserId: string;
    canvasId: string;
  },
  deps?: Partial<CanvasRuntimeDeps>,
): Promise<{
  nodes: CanvasNode[];
  activeFlowRun?: CanvasFlowRunState;
  activeFlowRuns?: CanvasFlowRunState[];
  creditUsd: number;
}> {
  const resolved = resolveRuntimeDeps(deps);
  if (!ObjectId.isValid(input.canvasId)) {
    return { nodes: [], creditUsd: 0 };
  }
  const canvasObjectId = new ObjectId(input.canvasId);
  let project = await resolved.findCanvasProject(canvasObjectId, input.clerkUserId);
  if (!project) {
    return { nodes: [], creditUsd: 0 };
  }

  // Without a worker, advance each independently leased flow under its original payer.
  const runs = runningFlows(project);
  if (!resolved.shouldUseWorkerQueueOnly() && runs.length) {
    const owner = project.clerkUserId;
    await Promise.allSettled(runs.map(async run => {
      const clerkUserId = run.runnerUserId ?? owner;
      if (run.activeWaveJobIds?.length) {
        await resolved.pollCanvasJobs({ clerkUserId, canvasId: input.canvasId, jobIds: run.activeWaveJobIds }).catch(() => {});
      }
      const now = new Date();
      await resolved.executeCanvasFlowTask({
        _id: new ObjectId(), kind: 'canvas_flow', lane: 'cpu', status: 'in_progress', targetId: input.canvasId,
        payload: { flowRunId: run.flowRunId, clerkUserId },
        attempts: 1, maxAttempts: 5, nextAttemptAt: now, createdAt: now, updatedAt: now,
      });
    }));
    project = (await resolved.findCanvasProject(canvasObjectId, input.clerkUserId)) ?? project;
  }

  const [nodes, creditUsd] = await Promise.all([
    resolved.healFinishedCanvasRuns(input.clerkUserId, project._id, project.nodes),
    resolved.readUserCreditUsd(input.clerkUserId),
  ]);

  // Project blocked flow steps onto cards without queuing the external inputs themselves.
  const activeFlowRuns = runningFlows(project);
  const current = currentFlow(project, activeFlowRuns);
  const waiting = new Set<string>();
  for (const run of activeFlowRuns) {
    const blocked = new Set([...(run.waitForNodeIds ?? []), ...run.failedNodeIds]);
    const pending = new Set(run.waves.slice(run.waveIndex).flat());
    for (const { source, target } of project.edges) {
      if (blocked.has(source) && pending.has(target) && !blocked.has(target)) waiting.add(target);
    }
  }
  return {
    nodes: nodes.map(node => waiting.has(node.id) && (!node.data.status || node.data.status === "idle")
      ? { ...node, data: { ...node.data, status: "queued" as const } } : node),
    activeFlowRuns,
    ...(current ? { activeFlowRun: current } : {}),
    creditUsd,
  };
}
