// Multi-wave canvas flow: start, stop, step lock, and the upstream wait that becomes a flow.
// Callers keep importing these from "@/service/canvas/execution/worker-runner".

import { ObjectId } from "mongodb";
import { lockedOutputMessage } from '@/service/canvas/review';
import { canvasMemberFilter } from "@/service/canvas/sharing/access";
import { canvasJobsCollection, canvasProjectsCollection } from "@/dao";
import type { CanvasEdge, CanvasFlowRunState, CanvasJob, CanvasNode, CanvasProject } from "@/model/canvas";
import type { WorkerTask } from "@/model/worker-task";
import { submitCanvasNodeJob } from "@/service/canvas/execution/executor";
import { computeExecutionWaves, resolveNodeInputs } from "@/service/canvas/core/graph";
import { findCanvasModel, getCanvasModelCatalog } from "@/service/canvas/catalog/model-catalog";
import type { CanvasModelSpec } from "@/model/canvas-model";
import { isExplainerPlannerNode } from "@/service/canvas/directors/explainer-planner";
import { isScroDirectorNode } from "@/service/canvas/directors/scro-director";
import { flowRerunNodeIds, isOutputStale } from "@/service/canvas/core/stale-outputs";
import { planFusedChain } from "@/service/canvas/core/chain-fusion";
import { submitFusedChain, type FusedChainSubmitResult } from "@/service/canvas/execution/flow/fused-submit";
import { scheduleCanvasFlowWorkerTask } from "@/service/worker/schedule";
import type { WorkerTaskExecutionResult } from "@/service/worker/task-executor";

export type CanvasFlowWorkerDeps = {
  getCatalog: () => Promise<CanvasModelSpec[]>;
  findCanvasProject: (canvasId: ObjectId, clerkUserId: string) => Promise<CanvasProject | null>;
  setActiveFlowRun: (
    canvasId: ObjectId,
    clerkUserId: string,
    activeFlowRun: CanvasFlowRunState,
    options?: { onlyIfRunningFlowId?: string; queueNodeId?: string; expectedLease?: Date },
  ) => Promise<boolean | void>;
  requestFlowNode: (canvasId: ObjectId, clerkUserId: string, flowRunId: string, nodeId: string, waitingOn: string[]) => Promise<boolean>;
  abortFlowRun: (canvasId: ObjectId, clerkUserId: string) => Promise<void>;
  scheduleFlowTask: (input: {
    canvasId: string;
    flowRunId: string;
    clerkUserId: string;
  }) => Promise<void> | void;
  markNodeFailed: (
    canvasId: ObjectId,
    clerkUserId: string,
    nodeId: string,
    error: string,
  ) => Promise<void>;
  markNodeQueued: (canvasId: ObjectId, clerkUserId: string, nodeId: string) => Promise<void>;
  submitNodeQueued: (input: {
    clerkUserId: string;
    canvasId: string;
    nodeId: string;
    flowRunId: string;
  }) => Promise<
    | { ok: true; job: CanvasJob; creditUsd: number }
    | { ok: false; error: string; job?: CanvasJob }
  >;
  findCanvasJobsByIds: (
    canvasId: ObjectId,
    clerkUserId: string,
    jobIds: ObjectId[],
  ) => Promise<CanvasJob[]>;
  // Existing jobs already created for this flowRunId so a retried step never double-charges.
  findFlowNodeJobs?: (
    canvasId: ObjectId,
    clerkUserId: string,
    flowRunId: string,
    nodeIds: string[],
  ) => Promise<CanvasJob[]>;
  // Queues a fused FFmpeg chain (head first) as one worker job.
  submitFusedChain?: (input: {
    clerkUserId: string;
    canvasId: string;
    flowRunId: string;
    nodeIds: string[];
  }) => Promise<FusedChainSubmitResult>;
  // True when this caller owns the flow step. False means another step is in progress.
  claimFlowStep: (canvasId: ObjectId, clerkUserId: string, flowRunId: string) => Promise<boolean>;
  now: () => Date;
};

// Lease long enough to cover audio/video duration probes (30s) and batch job inserts.
const FLOW_STEP_LOCK_MS = 90_000;

// Server-only checkpoint for completed nodes beyond the earliest unfinished wave.
// Older runs have only the wave cursor and active jobs.
type FlowCheckpoint = CanvasFlowRunState & { settledNodeIds?: string[] };
const SUBMIT_CONCURRENCY = 6;

// Drop the step lease before saving, so the next poll can take the following wave.
function flowRunWithoutLock(run: CanvasFlowRunState): CanvasFlowRunState {
  const next = { ...run };
  delete next.stepLockUntil;
  return next;
}

// Legacy flows were owner-paid; missing runner identity must never adopt an observer.
function flowRunnerFilter(clerkUserId: string) {
  return { $or: [{ "activeFlowRun.runnerUserId": clerkUserId }, { "activeFlowRun.runnerUserId": { $exists: false }, clerkUserId }] };
}

function defaultFlowDeps(): CanvasFlowWorkerDeps {
  return {
    getCatalog: getCanvasModelCatalog,
    findCanvasProject: async (canvasId, clerkUserId) => {
      const col = await canvasProjectsCollection();
      return col.findOne({ _id: canvasId, ...canvasMemberFilter(clerkUserId) });
    },
    setActiveFlowRun: async (canvasId, clerkUserId, activeFlowRun, options) => {
      const col = await canvasProjectsCollection();
      const filter = options?.onlyIfRunningFlowId
        ? {
            _id: canvasId,
            ...canvasMemberFilter(clerkUserId),
            $and: [flowRunnerFilter(clerkUserId)],
            "activeFlowRun.flowRunId": options.onlyIfRunningFlowId,
            "activeFlowRun.status": "running" as const,
            "activeFlowRun.aborted": { $ne: true },
            "activeFlowRun.requestRevision": activeFlowRun.requestRevision ?? { $exists: false },
            ...(options.expectedLease ? { "activeFlowRun.stepLockUntil": options.expectedLease } : {}),
          }
        : {
            _id: canvasId,
            ...canvasMemberFilter(clerkUserId),
            "activeFlowRun.status": { $ne: "running" as const },
            ...(options?.queueNodeId ? { 'outputLocks.nodeId': {$ne:options.queueNodeId}, nodes: { $elemMatch: { id: options.queueNodeId, "data.status": { $nin: ["queued", "running"] } } } } : {}),
          };
      const queuedNodeId = options?.queueNodeId;
      const res = await col.updateOne(filter, {
        $set: { activeFlowRun, updatedAt: activeFlowRun.updatedAt,
          ...(queuedNodeId ? { "nodes.$[target].data.status": "queued" } : {}) },
        ...(queuedNodeId ? { $unset: { "nodes.$[target].data.lastJobId": "" as const, "nodes.$[target].data.lastError": "" as const } } : {}),
      }, queuedNodeId ? { arrayFilters: [{ "target.id": queuedNodeId }] } : {});
      return res.modifiedCount === 1;
    },
    requestFlowNode: async (canvasId, clerkUserId, flowRunId, nodeId, waitingOn) => {
      const col = await canvasProjectsCollection();
      // Atomic append preserves an in-flight step and deduplicates concurrent clicks.
      const result = await col.updateOne(
        { _id: canvasId, ...canvasMemberFilter(clerkUserId), $and: [flowRunnerFilter(clerkUserId)], "activeFlowRun.flowRunId": flowRunId,
          "activeFlowRun.status": "running", "activeFlowRun.aborted": { $ne: true },
          'outputLocks.nodeId': {$ne:nodeId},
          "activeFlowRun.requestedNodeIds": { $ne: nodeId },
          nodes: { $elemMatch: { id: nodeId, "data.status": { $nin: ["queued", "running"] } } } },
        { $addToSet: { "activeFlowRun.requestedNodeIds": nodeId, "activeFlowRun.waitForNodeIds": { $each: waitingOn } },
          $inc: { "activeFlowRun.requestRevision": 1 },
          $set: { "nodes.$[target].data.status": "queued", updatedAt: new Date() },
          $unset: { "nodes.$[target].data.lastJobId": "", "nodes.$[target].data.lastError": "" } },
        { arrayFilters: [{ "target.id": nodeId }] },
      );
      if (result.modifiedCount === 1) return true;
      return Boolean(await col.findOne({ _id: canvasId, ...canvasMemberFilter(clerkUserId), $and: [flowRunnerFilter(clerkUserId)],
        "activeFlowRun.flowRunId": flowRunId, "activeFlowRun.status": "running",
        "activeFlowRun.requestedNodeIds": nodeId }));
    },
    abortFlowRun: async (canvasId, clerkUserId) => {
      const col = await canvasProjectsCollection();
      const now = new Date();
      await col.updateOne(
        { _id: canvasId, ...canvasMemberFilter(clerkUserId), "activeFlowRun.status": "running" },
        {
          $set: {
            "activeFlowRun.aborted": true,
            "activeFlowRun.status": "stopped",
            "activeFlowRun.updatedAt": now,
            updatedAt: now,
          },
        },
      );
      // Reset nodes that were pre-marked `queued` (e.g. waiting on upstream) without a live job.
      const project = await col.findOne({ _id: canvasId, ...canvasMemberFilter(clerkUserId) }, { projection: { nodes: 1 } });
      if (!project) return;
      const queuedNodes = project.nodes.filter(
        (n) => n.type === "model" && n.data.status === "queued",
      );
      if (queuedNodes.length === 0) return;
      const validJobIds = queuedNodes
        .map((n) => n.data.lastJobId)
        .filter((id): id is string => Boolean(id && ObjectId.isValid(id)))
        .map((id) => new ObjectId(id));
      const jobsCol = await canvasJobsCollection();
      const liveJobs =
        validJobIds.length > 0
          ? await jobsCol
              .find({
                _id: { $in: validJobIds },
                canvasId,
                status: { $in: ["queued", "running"] },
              })
              .toArray()
          : [];
      const liveJobIdSet = new Set(liveJobs.map((j) => j._id.toHexString()));
      for (const node of queuedNodes) {
        if (node.data.lastJobId && liveJobIdSet.has(node.data.lastJobId)) continue;
        const restoredStatus = node.data.outputUrl?.trim() ? "completed" : "idle";
        await col.updateOne(
          { _id: canvasId, ...canvasMemberFilter(clerkUserId), nodes: { $elemMatch: { id: node.id, "data.status": "queued", "data.lastJobId": node.data.lastJobId ?? { $exists: false } } } },
          {
            $set: { "nodes.$.data.status": restoredStatus, updatedAt: now },
            $unset: { "nodes.$.data.lastError": "" },
          },
        );
      }
    },
    scheduleFlowTask: (input) => scheduleCanvasFlowWorkerTask(input),
    markNodeFailed: async (canvasId, clerkUserId, nodeId, error) => {
      const col = await canvasProjectsCollection();
      const now = new Date();
      await col.updateOne(
        { _id: canvasId, ...canvasMemberFilter(clerkUserId), nodes: { $elemMatch: { id: nodeId, "data.status": { $ne: "running" }, "data.lastJobId": { $exists: false } } } },
        {
          $set: {
            "nodes.$.data.status": "failed",
            "nodes.$.data.lastError": error,
            updatedAt: now,
          },
        },
      );
    },
    markNodeQueued: async (canvasId, clerkUserId, nodeId) => {
      const col = await canvasProjectsCollection();
      await col.updateOne(
        { _id: canvasId, ...canvasMemberFilter(clerkUserId), nodes: { $elemMatch: { id: nodeId, "data.status": { $ne: "running" }, "data.lastJobId": { $exists: false } } } },
        { $set: { "nodes.$.data.status": "queued", updatedAt: new Date() }, $unset: { "nodes.$.data.lastError": "" } },
      );
    },
    submitNodeQueued: (input) =>
      submitCanvasNodeJob({
        ...input,
        queueToWorker: true,
      }),
    submitFusedChain: (input) => submitFusedChain(input),
    findCanvasJobsByIds: async (canvasId, clerkUserId, jobIds) => {
      if (jobIds.length === 0) return [];
      const projects = await canvasProjectsCollection();
      if (!await projects.findOne({ _id: canvasId, ...canvasMemberFilter(clerkUserId) })) return [];
      const col = await canvasJobsCollection();
      return col.find({ _id: { $in: jobIds }, canvasId }).toArray();
    },
    findFlowNodeJobs: async (canvasId, clerkUserId, flowRunId, nodeIds) => {
      if (nodeIds.length === 0) return [];
      const col = await canvasJobsCollection();
      return col
        .find({ canvasId, clerkUserId, flowRunId, nodeId: { $in: nodeIds } })
        .sort({ createdAt: -1 })
        .toArray();
    },
    claimFlowStep: async (canvasId, clerkUserId, flowRunId) => {
      const col = await canvasProjectsCollection();
      const now = new Date();
      const res = await col.updateOne(
        {
          _id: canvasId,
          $and: [canvasMemberFilter(clerkUserId), flowRunnerFilter(clerkUserId)],
          "activeFlowRun.flowRunId": flowRunId,
          "activeFlowRun.status": "running",
          "activeFlowRun.aborted": { $ne: true },
          $or: [
            { "activeFlowRun.stepLockUntil": { $exists: false } },
            { "activeFlowRun.stepLockUntil": null },
            { "activeFlowRun.stepLockUntil": { $lte: now } },
          ],
        },
        { $set: { "activeFlowRun.stepLockUntil": new Date(now.getTime() + FLOW_STEP_LOCK_MS) } },
      );
      return res.modifiedCount === 1;
    },
    now: () => new Date(),
  };
}

function isBusyStatus(status: string | undefined): boolean {
  return status === "queued" || status === "running";
}

// Planner cards provide configuration, not jobs in the execution waves.
function needsOutput(node: CanvasNode): boolean {
  return node.type === "model" && !isExplainerPlannerNode(node) && !isScroDirectorNode(node) &&
    (node.data.status === "failed" || isBusyStatus(node.data.status) ||
      (!node.data.outputUrl?.trim() && !node.data.text?.trim()));
}

export function busyUpstreamModelIds(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  nodeId: string,
): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out: string[] = [];
  for (const edge of edges) {
    if (edge.target !== nodeId || out.includes(edge.source)) continue;
    const source = byId.get(edge.source);
    if (source && needsOutput(source)) out.push(source.id);
  }
  return out;
}

// nodeId -> job id for wave nodes whose last job is still queued or running.
async function activeNodeJobIds(
  project: CanvasProject,
  nodeIds: readonly string[],
  deps: CanvasFlowWorkerDeps,
  canvasId: ObjectId,
  clerkUserId: string,
): Promise<Map<string, string>> {
  const byJobId = new Map<string, string>();
  for (const nodeId of nodeIds) {
    const node = project.nodes.find((n) => n.id === nodeId);
    const jobId = node?.data.lastJobId;
    if (node && isBusyStatus(node.data.status) && jobId && ObjectId.isValid(jobId)) byJobId.set(jobId, nodeId);
  }
  const out = new Map<string, string>();
  if (byJobId.size === 0) return out;
  const jobs = await deps.findCanvasJobsByIds(canvasId, clerkUserId, [...byJobId.keys()].map((id) => new ObjectId(id)));
  for (const job of jobs) {
    const nodeId = byJobId.get(job._id.toHexString());
    // The job may settle between the graph read and this lookup. Adopt that exact job
    // anyway: the normal wave poll handles success/failure without submitting it twice.
    if (nodeId === job.nodeId) out.set(job.nodeId, job._id.toHexString());
  }
  return out;
}

// Single-node Run while a wired upstream node is still running: wait for it, then run this node.
// Returns null when nothing upstream is running, so the caller submits right away.
export async function startCanvasNodeAfterUpstream(
  params: { clerkUserId: string; canvasId: string; nodeId: string },
  deps?: Partial<CanvasFlowWorkerDeps>,
): Promise<
  | { ok: true; activeFlowRun: CanvasFlowRunState; waitingOn: string[] }
  | { ok: false; error: string }
  | null
> {
  if (!ObjectId.isValid(params.canvasId)) return null;
  const resolved = { ...defaultFlowDeps(), ...deps };
  const canvasObjectId = new ObjectId(params.canvasId);
  const project = await resolved.findCanvasProject(canvasObjectId, params.clerkUserId);
  if (!project) return null;
  const target = project.nodes.find((node) => node.id === params.nodeId);
  if (!target || target.type !== "model") return null;
  if (project.outputLocks?.some(lock=>lock.nodeId===target.id)) return {ok:false,error:lockedOutputMessage};
  const waitingOn = busyUpstreamModelIds(project.nodes, project.edges, params.nodeId);
  const active = project.activeFlowRun;
  if (active?.status === 'running' && active.assistantApproval) return {ok:false,error:'Assistant-approved scope is locked. Wait for it to finish.'};
  if (active?.status === "running" && (active.runnerUserId ?? project.clerkUserId) !== params.clerkUserId) {
    return { ok: false, error: "此工作流由其他使用者付款，不能追加執行" };
  }
  // Watching an input does not mean the user has requested its generation yet.
  if (active?.status === "running" && !active.aborted &&
      !active.waitForNodeIds?.includes(params.nodeId) && !active.failedNodeIds.includes(params.nodeId) &&
      (active.waves.slice(active.waveIndex).flat().includes(params.nodeId) || active.requestedNodeIds?.includes(params.nodeId))) {
    return { ok: true, activeFlowRun: active, waitingOn };
  }
  // Reject missing inline inputs now. Wired busy ports are validated against fresh outputs at submit.
  if (waitingOn.length > 0) {
    const catalog = await resolved.getCatalog();
    const spec = target.data.modelId ? findCanvasModel(target.data.modelId, catalog) : undefined;
    if (!spec) return { ok: false, error: "找不到可執行的模型" };
    const check = resolveNodeInputs(target.id, project.nodes, project.edges, catalog);
    if (!check.ok) {
      const unresolved = check.missingRequiredFields.filter((field) => !project.edges.some(
        (edge) => edge.target === target.id && edge.targetHandle === field && waitingOn.includes(edge.source),
      ));
      const missingOthers = check.missingUpstreamNodeIds.filter((id) => !waitingOn.includes(id));
      if (unresolved.length || missingOthers.length || check.reason) {
        return { ok: false, error: check.reason ?? `缺少必要輸入：${[...unresolved, ...missingOthers].join(", ")}` };
      }
    }
  }
  if (active?.status === "running" && !active.aborted) {
    if (waitingOn.length === 0) return null;
    const plannedNodes = new Set(active.waves.flat());
    const externalUpstream = waitingOn.filter((id) => !plannedNodes.has(id));
    const accepted = await resolved.requestFlowNode(canvasObjectId, params.clerkUserId, active.flowRunId, params.nodeId, externalUpstream);
    if (!accepted) return { ok: false, error: "工作流狀態已變更，請重新執行" };
    const updated = await resolved.findCanvasProject(canvasObjectId, params.clerkUserId);
    return { ok: true, activeFlowRun: updated?.activeFlowRun ?? active, waitingOn };
  }
  if (waitingOn.length === 0) return null;
  const started = await startCanvasFlowRun(
    { clerkUserId: params.clerkUserId, canvasId: params.canvasId, nodeIds: [...waitingOn, params.nodeId], rerunNodeIds: [params.nodeId], waitForNodeIds: waitingOn, queueNodeId: params.nodeId },
    resolved,
  );
  if (!started.ok) {
    const current = (await resolved.findCanvasProject(canvasObjectId, params.clerkUserId))?.activeFlowRun;
    if (current?.status === "running" && current.waves.slice(current.waveIndex).flat().includes(params.nodeId)) {
      return { ok: true, activeFlowRun: current, waitingOn };
    }
    return started;
  }
  return { ...started, waitingOn };
}

// True when this flow will (re)generate the node: same rule as the wave loop's skip check.
function nodeWillRun(node: CanvasNode | undefined, run: CanvasFlowRunState): boolean {
  if (!node || isBusyStatus(node.data.status)) return false;
  const mustRerun = run.rerunAll || run.rerunNodeIds?.includes(node.id) || isOutputStale(node.data);
  return !(node.data.status === "completed" && node.data.outputUrl?.trim() && !mustRerun);
}

// Head node id -> fused chain (head first), for heads whose chain has at least one follower.
export function planWaveChains(
  project: Pick<CanvasProject, "nodes" | "edges">,
  run: CanvasFlowRunState,
  waveIndex: number,
  heads: readonly string[],
  failed: ReadonlySet<string>,
  pendingInputs?: ReadonlySet<string>,
): Map<string, string[]> {
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  const pending = new Set(
    run.waves
      .slice(waveIndex)
      .flat()
      .filter((id) => !failed.has(id) && nodeWillRun(byId.get(id), run)),
  );
  const out = new Map<string, string[]>();
  const claimed = new Set<string>();
  for (const headId of heads) {
    const chain = planFusedChain({
      nodes: project.nodes,
      edges: project.edges,
      headId,
      // A busy side input blocks fusion even though it cannot itself join the chain.
      willRun: (id) => (pendingInputs?.has(id) ?? pending.has(id)) || failed.has(id),
      canClaim: (id) => pending.has(id) && !run.waitForNodeIds?.includes(id) && !claimed.has(id) && !heads.includes(id),
    });
    if (chain.length < 2) continue;
    chain.forEach((id) => claimed.add(id));
    out.set(headId, chain);
  }
  return out;
}

// Keeps only the listed nodes in each wave and drops waves left empty.
export function filterFlowWaves(waves: string[][], nodeIds: readonly string[]): string[][] {
  const keep = new Set(nodeIds);
  return waves.map((wave) => wave.filter((id) => keep.has(id))).filter((wave) => wave.length > 0);
}

export async function startCanvasFlowRun(
  params: {
    clerkUserId: string;
    canvasId: string;
    nodeIds?: string[];
    rerunNodeIds?: string[];
    rerunAll?: boolean;
    waitForNodeIds?: string[];
    queueNodeId?: string;
  },
  deps?: Partial<CanvasFlowWorkerDeps>,
): Promise<
  | { ok: true; activeFlowRun: CanvasFlowRunState }
  | { ok: false; error: string }
> {
  if (!ObjectId.isValid(params.canvasId)) {
    return { ok: false, error: "找不到畫布專案" };
  }
  const resolved = { ...defaultFlowDeps(), ...deps };
  const canvasObjectId = new ObjectId(params.canvasId);
  const project = await resolved.findCanvasProject(canvasObjectId, params.clerkUserId);
  if (!project) {
    return { ok: false, error: "找不到畫布專案" };
  }
  if (project.activeFlowRun?.status === "running") {
    return { ok: false, error: "這張畫布已有工作流正在執行中，請先等待完成或停止後再試" };
  }

  let waves: string[][];
  const waitFor = new Set(params.waitForNodeIds ?? []);
  try {
    waves = computeExecutionWaves(project.nodes, project.edges);
    if (params.nodeIds) {
      // Observe external inputs without expanding the paid execution scope.
      const scope = new Set(params.nodeIds);
      const unavailable = new Set(project.nodes.filter(needsOutput).map(n => n.id));
      for (const edge of project.edges) {
        if (scope.has(edge.target) && !waitFor.has(edge.target) && !scope.has(edge.source) && unavailable.has(edge.source)) waitFor.add(edge.source);
      }
      waves = filterFlowWaves(waves, [...scope, ...waitFor]);
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "畫布連線有循環，無法執行",
    };
  }
  if (waves.length === 0) {
    return { ok: false, error: "畫布上沒有可執行的模型或工具節點" };
  }

  const now = resolved.now();
  const flowRunId = `flow-${crypto.randomUUID().slice(0, 8)}`;
  // Captured now, so a later autosave cannot clear the old-version mark before this run starts.
  const rerunNodeIds = flowRerunNodeIds(project.nodes, project.edges, params.rerunNodeIds ?? []);
  const activeFlowRun: CanvasFlowRunState = {
    flowRunId,
    runnerUserId: params.clerkUserId,
    status: "running",
    currentWave: 1,
    totalWaves: waves.length,
    waveIndex: 0,
    waves,
    activeWaveJobIds: [],
    failedNodeIds: [],
    ...(rerunNodeIds.length > 0 ? { rerunNodeIds } : {}),
    ...(params.rerunAll ? { rerunAll: true } : {}),
    ...(waitFor.size ? { waitForNodeIds: [...waitFor] } : {}),
    aborted: false,
    startedAt: now,
    updatedAt: now,
  };

  // A locked, completed upstream can still be reused by downstream steps.
  const planned = new Set(activeFlowRun.waves.flat());
  if (project.outputLocks?.some(lock=>planned.has(lock.nodeId) && nodeWillRun(project.nodes.find(n=>n.id===lock.nodeId),activeFlowRun))) {
    return {ok:false,error:lockedOutputMessage};
  }
  const started = await resolved.setActiveFlowRun(canvasObjectId, params.clerkUserId, activeFlowRun,
    params.queueNodeId ? { queueNodeId: params.queueNodeId } : undefined);
  if (started === false) {
    return { ok: false, error: "這張畫布已有工作流正在執行中，請先等待完成或停止後再試" };
  }
  await resolved.scheduleFlowTask({
    canvasId: params.canvasId,
    flowRunId,
    clerkUserId: params.clerkUserId,
  });

  return { ok: true, activeFlowRun };
}

export async function stopCanvasFlowRun(
  params: { clerkUserId: string; canvasId: string },
  deps?: Partial<CanvasFlowWorkerDeps>,
): Promise<void> {
  if (!ObjectId.isValid(params.canvasId)) return;
  const resolved = { ...defaultFlowDeps(), ...deps };
  await resolved.abortFlowRun(new ObjectId(params.canvasId), params.clerkUserId);
}

export async function executeCanvasFlowTask(
  task: WorkerTask,
  deps?: Partial<CanvasFlowWorkerDeps>,
): Promise<WorkerTaskExecutionResult> {
  if (!ObjectId.isValid(task.targetId)) {
    return { outcome: "failed", error: "無效的 Canvas ID", permanent: true };
  }
  const clerkUserId = String(task.payload?.clerkUserId ?? "");
  const flowRunId = String(task.payload?.flowRunId ?? "");
  if (!clerkUserId || !flowRunId) {
    return { outcome: "failed", error: "缺少 Canvas flow metadata", permanent: true };
  }

  const resolved = { ...defaultFlowDeps(), ...deps };
  const canvasObjectId = new ObjectId(task.targetId);
  const project = await resolved.findCanvasProject(canvasObjectId, clerkUserId);
  const run = project?.activeFlowRun;
  if (!project || !run || run.flowRunId !== flowRunId || (run.runnerUserId ?? project.clerkUserId) !== clerkUserId) {
    return { outcome: "completed", stage: "flow_superseded" };
  }
  if (run.aborted || run.status === "stopped") {
    return { outcome: "completed", stage: "flow_aborted" };
  }
  if (run.status === "completed" || run.status === "failed") {
    return { outcome: "completed", stage: `flow_${run.status}` };
  }

  // One owner per step. The page poll and the local after() loop both call this.
  const claimed = await resolved.claimFlowStep(canvasObjectId, clerkUserId, flowRunId);
  if (!claimed) {
    return { outcome: "requeue", delayMs: 3_000, stage: "flow_locked" };
  }
  const owned = await resolved.findCanvasProject(canvasObjectId, clerkUserId);
  const ownedRun = owned?.activeFlowRun;
  if (owned && ownedRun?.status === "running" && ownedRun.requestedNodeIds?.length) {
    // Only the step owner changes waves. Requests survive navigation and a concurrent save.
    const planned = new Set(ownedRun.waves.flat());
    const additions = ownedRun.requestedNodeIds.filter((id) => !planned.has(id));
    // A later explicit Run promotes a watched intermediate node to a requested step.
    const requested = new Set(ownedRun.requestedNodeIds);
    ownedRun.waitForNodeIds = (ownedRun.waitForNodeIds ?? []).filter(id => !requested.has(id));
    const waiting = ownedRun.waitForNodeIds.filter((id) => !planned.has(id));
    const ordered = filterFlowWaves(computeExecutionWaves(owned.nodes, owned.edges), [...waiting, ...additions]);
    ownedRun.waves = [...ownedRun.waves, ...ordered];
    ownedRun.totalWaves = ownedRun.waves.length;
    ownedRun.rerunNodeIds = [...new Set([...(ownedRun.rerunNodeIds ?? []), ...additions])];
  }
  if (!owned || !ownedRun || ownedRun.flowRunId !== flowRunId || (ownedRun.runnerUserId ?? owned.clerkUserId) !== clerkUserId) {
    return { outcome: "completed", stage: "flow_superseded" };
  }
  if (ownedRun.aborted || ownedRun.status === "stopped") {
    return { outcome: "completed", stage: "flow_aborted" };
  }
  if (ownedRun.status === "completed" || ownedRun.status === "failed") {
    return { outcome: "completed", stage: `flow_${ownedRun.status}` };
  }

  const saveConflict = async (): Promise<WorkerTaskExecutionResult> => {
    const current = (await resolved.findCanvasProject(canvasObjectId, clerkUserId))?.activeFlowRun;
    if (current?.status === "running" && current.flowRunId === flowRunId &&
        (current.requestRevision !== ownedRun.requestRevision ||
          current.stepLockUntil?.getTime() !== ownedRun.stepLockUntil?.getTime())) {
      return { outcome: "requeue", delayMs: 3_000, stage: "flow_changed" };
    }
    return { outcome: "completed", stage: "flow_aborted" };
  };
  const failedSet = new Set(ownedRun.failedNodeIds ?? []);
  const settled = new Set((ownedRun as FlowCheckpoint).settledNodeIds);
  // A manual retry runs outside the original flow. Only its published output unblocks children.
  for (const id of failedSet) {
    const node = owned.nodes.find(n => n.id === id);
    if (node?.data.status === "completed" && !needsOutput(node)) {
      failedSet.delete(id);
      settled.add(id);
    }
  }
  const pending = new Set(ownedRun.waves.slice(ownedRun.waveIndex).flat()
    .filter(id => !settled.has(id) && !failedSet.has(id)));
  const active = new Map<string, string>();
  const record = (job: CanvasJob) => {
    // A finished job can precede the graph write. Recheck watched inputs on the graph.
    if (job.status === "completed" && ownedRun.waitForNodeIds?.includes(job.nodeId)) return;
    if (isBusyStatus(job.status)) active.set(job.nodeId, job._id.toHexString());
    else {
      pending.delete(job.nodeId);
      if (job.status === "failed") failedSet.add(job.nodeId);
      else settled.add(job.nodeId);
    }
  };
  // Poll the whole frontier, including jobs from deeper branches and fused followers.
  const ids = ownedRun.activeWaveJobIds.filter(id => ObjectId.isValid(id)).map(id => new ObjectId(id));
  if (ids.length) {
    const jobs = await resolved.findCanvasJobsByIds(canvasObjectId, clerkUserId, ids);
    jobs.forEach(record);
  }

  // Re-evaluate after cached outputs, recovered jobs, or synchronous submissions settle.
  while (pending.size > active.size) {
    const fresh = await resolved.findCanvasProject(canvasObjectId, clerkUserId);
    if (!fresh?.activeFlowRun || fresh.activeFlowRun.flowRunId !== flowRunId || (fresh.activeFlowRun.runnerUserId ?? fresh.clerkUserId) !== clerkUserId || fresh.activeFlowRun.aborted || fresh.activeFlowRun.status !== "running") {
      return { outcome: "completed", stage: "flow_aborted" };
    }

    const parents = new Map<string, string[]>();
    for (const { source, target } of fresh.edges) {
      const inputs = parents.get(target) ?? [];
      inputs.push(source);
      parents.set(target, inputs);
    }
    const runnableIds: string[] = [];
    const before = pending.size;
    for (const nodeId of pending) {
      if (active.has(nodeId)) continue;
      const inputs = parents.get(nodeId) ?? [];
      if (inputs.some(id => failedSet.has(id) || pending.has(id))) continue;
      const node = fresh.nodes.find((n) => n.id === nodeId);
      if (ownedRun.waitForNodeIds?.includes(nodeId)) {
        // Observe only. An idle input may have no job for many scheduler ticks.
        if (node && !needsOutput(node)) {
          pending.delete(nodeId);
          settled.add(nodeId);
        } else if (isBusyStatus(node?.data.status) && node?.data.lastJobId) {
          runnableIds.push(nodeId);
        }
        continue;
      }
      const mustRerun =
        ownedRun.rerunAll || ownedRun.rerunNodeIds?.includes(nodeId) || isOutputStale(node?.data ?? {});
      // Completed nodes are reused unless this run regenerates every node, or that old preview.
      if (node?.data.status === "completed" && (ownedRun.waitForNodeIds?.includes(nodeId) || (node.data.outputUrl?.trim() && !mustRerun))) {
        pending.delete(nodeId);
        settled.add(nodeId);
        continue;
      }
      runnableIds.push(nodeId);
    }

    if (!runnableIds.length) {
      if (pending.size < before) continue;
      // A blocked frontier can have no active jobs until the user runs an input.
      break;
    }

    // A node already running from its own Run is watched, not submitted (and charged) again.
    const adoptedJobIds = await activeNodeJobIds(fresh, runnableIds, resolved, canvasObjectId, clerkUserId);
    // An explicit wait observes an existing job and never restarts an upstream generation.
    let toSubmit = runnableIds.filter(id => !adoptedJobIds.has(id) && !ownedRun.waitForNodeIds?.includes(id));
    if (!toSubmit.length && !adoptedJobIds.size && before === pending.size) break;

    // Idempotency guard: if a prior step already created a job for (flowRunId, nodeId),
    // adopt/settle it instead of submitting & charging a second time.
    const findFlowNodeJobs = deps ? deps.findFlowNodeJobs : resolved.findFlowNodeJobs;
    if (toSubmit.length > 0 && findFlowNodeJobs) {
      const existingFlowJobs = await findFlowNodeJobs(canvasObjectId, clerkUserId, flowRunId, toSubmit);
      const existingByNode = new Map<string, CanvasJob>();
      for (const job of existingFlowJobs) {
        if (!existingByNode.has(job.nodeId)) existingByNode.set(job.nodeId, job);
      }
      const remaining: string[] = [];
      for (const nodeId of toSubmit) {
        const existing = existingByNode.get(nodeId);
        if (!existing) {
          remaining.push(nodeId);
        } else record(existing);
      }
      toSubmit = remaining;
    }
    adoptedJobIds.forEach((id, nodeId) => active.set(nodeId, id));
    for (const id of failedSet) pending.delete(id);
    if (!toSubmit.length) continue;

    // Submit only ready steps. Fused FFmpeg jobs pre-charge followers and fail them with the head.
    const submitOne = (nodeId: string) =>
      resolved.submitNodeQueued({ clerkUserId, canvasId: task.targetId, nodeId, flowRunId });
    // Each approved submission CASes a fresh graph snapshot; avoid racing our own node claims.
    const limit = ownedRun.assistantApproval ? 1 : SUBMIT_CONCURRENCY;
    for (let offset = 0; offset < toSubmit.length; offset += limit) {
      // Do not start another batch after cancellation or lease takeover.
      const latest = (await resolved.findCanvasProject(canvasObjectId, clerkUserId))?.activeFlowRun;
      if (latest?.flowRunId !== flowRunId || latest.status !== "running" || latest.aborted) {
        return { outcome: "completed", stage: "flow_aborted" };
      }
      if (latest.stepLockUntil?.getTime() !== ownedRun.stepLockUntil?.getTime() ||
          (ownedRun.stepLockUntil && ownedRun.stepLockUntil <= resolved.now())) {
        return { outcome: "requeue", delayMs: 3_000, stage: "flow_locked" };
      }
      const batch = toSubmit.slice(offset, offset + limit);
      const submitted = await Promise.all(batch.map(submitOne));
      for (const [index, res] of submitted.entries()) {
        if (res.ok) record(res.job);
        else {
          const nodeId = batch[index]!;
          pending.delete(nodeId);
          failedSet.add(nodeId);
          await resolved.markNodeFailed(canvasObjectId, clerkUserId, nodeId, res.error);
        }
      }
    }
  }

  if (pending.size || active.size) {
    // Keep the legacy progress cursor at the earliest unfinished wave.
    const waveIndex = ownedRun.waves.findIndex(wave => wave.some(id => pending.has(id)));
    const nextRun: FlowCheckpoint = {
      ...flowRunWithoutLock(ownedRun),
      currentWave: waveIndex + 1,
      waveIndex,
      activeWaveJobIds: [...active.values()],
      settledNodeIds: [...settled],
      failedNodeIds: [...failedSet],
      updatedAt: resolved.now(),
    };
    const saved = await resolved.setActiveFlowRun(canvasObjectId, clerkUserId, nextRun, {
      onlyIfRunningFlowId: flowRunId, expectedLease: ownedRun.stepLockUntil,
    });
    if (saved === false) return saveConflict();
    return {
      outcome: "requeue",
      delayMs: 3_000,
      progress: Math.min(95, Math.round((1 - pending.size / ownedRun.waves.flat().length) * 100)),
      stage: `wave_${waveIndex + 1}_running`,
    };
  }

  const finalStatus = failedSet.size > 0 ? "failed" : "completed";
  const finishedRun: CanvasFlowRunState = {
    ...flowRunWithoutLock(ownedRun),
    status: finalStatus,
    currentWave: ownedRun.waves.length,
    totalWaves: ownedRun.waves.length,
    waveIndex: ownedRun.waves.length,
    activeWaveJobIds: [],
    failedNodeIds: [...failedSet],
    ...(failedSet.size > 0 ? { error: `${failedSet.size} 個節點執行失敗` } : {}),
    updatedAt: resolved.now(),
  };
  const saved = await resolved.setActiveFlowRun(canvasObjectId, clerkUserId, finishedRun, {
    onlyIfRunningFlowId: flowRunId, expectedLease: ownedRun.stepLockUntil,
  });
  if (saved === false) {
    return saveConflict();
  }
  return {
    outcome: "completed",
    stage: `flow_${finalStatus}`,
  };
}
