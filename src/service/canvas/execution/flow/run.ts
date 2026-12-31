// Multi-wave canvas flow: start, stop, step lock, and the upstream wait that becomes a flow.
// Callers keep importing these from "@/service/canvas/execution/worker-runner".

import { ObjectId, type Filter } from "mongodb";
import { frontierPoll, planFrontier } from './frontier';
import { getClientPromise } from '@/dao/mongo';
import { quoteFlow } from './spending';
import { AdmissionError, reserveFlow } from './reservations';
import { persistUxEvent } from '@/service/analytics/ux-tracker';
import type { CanvasBudgetIssue } from '@/model/canvas-budget';
import { wakeCanvasFlowsForUpstreamChange } from './wake';
import { findFlow, flowPath, flowWriteIds, runningFlows } from '@/service/canvas/core/active-flows';
import { lockedOutputMessage } from '@/service/canvas/review';
import { canvasMemberFilter } from "@/service/canvas/sharing/access";
import { canvasJobsCollection, canvasProjectsCollection } from "@/dao";
import type { CanvasFlowRunState, CanvasJob, CanvasNode, CanvasProject } from "@/model/canvas";
import type { WorkerTask } from "@/model/worker-task";
import { submitCanvasNodeJob } from "@/service/canvas/execution/executor";
import { computeExecutionWaves, isNewerJob, resolveNodeInputs } from "@/service/canvas/core/graph";
import { findCanvasModel, getCanvasModelCatalog } from "@/service/canvas/catalog/model-catalog";
import type { CanvasModelSpec } from "@/model/canvas-model";
import { busyUpstreamModelIds, isBusyStatus, needsOutput, unavailableOutputIds } from "./upstream";
import { flowRerunNodeIds, isOutputStale } from "@/service/canvas/core/stale-outputs";
import { planFusedChain } from "@/service/canvas/core/chain-fusion";
import { pollSingleCanvasJobById } from '../jobs/poll';
import { submitFusedChain, type FusedChainSubmitResult } from "@/service/canvas/execution/flow/fused-submit";
import { scheduleCanvasFlowWorkerTask } from "@/service/worker/schedule";
import type { WorkerTaskExecutionResult } from "@/service/worker/task-executor";

export { busyUpstreamModelIds, wakeCanvasFlowsForUpstreamChange };

export type CanvasFlowWorkerDeps = {
  getCatalog: () => Promise<CanvasModelSpec[]>;
  findCanvasProject: (canvasId: ObjectId, clerkUserId: string) => Promise<CanvasProject | null>;
  setActiveFlowRun: (
    canvasId: ObjectId,
    clerkUserId: string,
    activeFlowRun: CanvasFlowRunState,
    options?: { onlyIfRunningFlowId?: string; queueNodeId?: string; expectedLease?: Date; snapshot?: CanvasProject },
  ) => Promise<boolean | void>;
  requestFlowNode: (canvasId: ObjectId, clerkUserId: string, flowRunId: string, nodeId: string, waitingOn: string[], snapshot: CanvasProject) => Promise<boolean>;
  abortFlowRun: (canvasId: ObjectId, clerkUserId: string, flowRunId?: string) => Promise<void>;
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
    | { ok: false; error: string; job?: CanvasJob; upstreamPending?: true }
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
const SUBMIT_CONCURRENCY = 6;

// Drop the step lease before saving, so the next poll can take the following wave.
function flowRunWithoutLock(run: CanvasFlowRunState): CanvasFlowRunState {
  const next = { ...run };
  delete next.stepLockUntil;
  return next;
}

// Legacy flows were owner-paid; missing runner identity must never adopt an observer.
function flowRunnerFilter(clerkUserId: string, path: string) {
  return { $or: [{ [`${path}.runnerUserId`]: clerkUserId }, { [`${path}.runnerUserId`]: { $exists: false }, clerkUserId }] };
}

// Admission CAS covers reservations and requests, without conflicting with unrelated lease renewals.
function reservationFilter(project: CanvasProject): Filter<CanvasProject> {
  const runs = runningFlows(project);
  return {
    $expr: { $setEquals: [
      { $map: { input: { $filter: { input: { $concatArrays: [
        ['$activeFlowRun'],
        { $map: { input: { $objectToArray: { $ifNull: ['$parallelFlowRuns', {}] } }, as: 'pair', in: '$$pair.v' } },
      ] }, as: 'run', cond: { $and: [{ $eq: ['$$run.status', 'running'] }, { $ne: ['$$run.aborted', true] }] } } },
      as: 'run', in: ['$$run.flowRunId', { $ifNull: ['$$run.requestRevision', 0] }] } },
      { $literal: runs.map(run => [run.flowRunId, run.requestRevision ?? 0]) },
    ] },
  };
}

// Keep recent terminal runs for polling, even if many groups finish at once.
const trimParallelHistory = { $set: { parallelFlowRuns: { $let: {
  vars: { entries: { $objectToArray: { $ifNull: ['$parallelFlowRuns', {}] } } },
  in: { $arrayToObject: { $concatArrays: [
    { $filter: { input: '$$entries', as: 'entry', cond: { $eq: ['$$entry.v.status', 'running'] } } },
    { $slice: [{ $sortArray: { input: { $filter: { input: '$$entries', as: 'entry', cond: { $ne: ['$$entry.v.status', 'running'] } } }, sortBy: { 'v.updatedAt': -1 } } }, 8] },
  ] } },
} } } };

function lookup(project: CanvasProject | null, flowRunId: string) {
  return project ? findFlow(project, flowRunId) : undefined;
}

// Both manual and Assistant starts install their exact snapshot and reserve in one commit.
export async function admitFlow(project:CanvasProject,run:CanvasFlowRunState,
  install:(session:import('mongodb').ClientSession)=>Promise<boolean>,clientPromise=getClientPromise()) {
  const [client,catalog]=await Promise.all([clientPromise,getCanvasModelCatalog()]);
  const quote=await quoteFlow(project,run,catalog);
  const clerkUserId=run.runnerUserId!;
  await persistUxEvent({event:'workflow_cost_estimated',source:'server',clerkUserId,
    params: quote.unbounded ? { unbounded: true } : { requiredUsd: quote.requiredUsd }});
  run.spendingCaps=quote.costs;
  try {
    return await client.withSession(session=>session.withTransaction(async()=>{
      if(!await install(session))return false;
      await reserveFlow(project,run,quote,session);
      return true;
    }));
  } catch(error) {
    if(error instanceof AdmissionError && error.issue.requiredUsd>error.issue.availableUsd)
      await persistUxEvent({event:'workflow_insufficient_credit',source:'server',clerkUserId,
        params: { requiredUsd: error.issue.requiredUsd, availableUsd: error.issue.availableUsd, unbounded: !!error.issue.unbounded }});
    throw error;
  }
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
      const path = flowPath(activeFlowRun.flowRunId);
      const filter: Filter<CanvasProject> = { _id: canvasId, ...canvasMemberFilter(clerkUserId) };
      if (options?.onlyIfRunningFlowId) {
        Object.assign(filter, {
          $and: [flowRunnerFilter(clerkUserId, path)],
          [`${path}.flowRunId`]: options.onlyIfRunningFlowId,
          [`${path}.status`]: 'running',
          [`${path}.aborted`]: { $ne: true },
          [`${path}.requestRevision`]: activeFlowRun.requestRevision ?? { $exists: false },
          ...(options.expectedLease ? { [`${path}.stepLockUntil`]: options.expectedLease } : {}),
        });
      } else {
        if (!options?.snapshot) return false;
        Object.assign(filter, reservationFilter(options.snapshot), {
          [`${path}.status`]: { $ne: 'running' },
          nodes: { $not: { $elemMatch: { id: { $in: flowWriteIds(activeFlowRun) }, 'data.status': { $in: ['queued', 'running'] } } } },
          outputLocks: options.snapshot.outputLocks ?? { $exists: false },
          ...(options.queueNodeId ? { 'nodes.id': options.queueNodeId } : {}),
        });
      }
      if (path !== 'activeFlowRun' && activeFlowRun.status !== 'running') {
        const res = await col.updateOne(filter, [
          { $set: { [path]: { $literal: activeFlowRun }, updatedAt: activeFlowRun.updatedAt } }, trimParallelHistory,
        ]);
        return res.modifiedCount === 1;
      }
      const queuedNodeId = options?.queueNodeId;
      const write = async (session?: import('mongodb').ClientSession) => col.updateOne(filter, {
        $set: { [path]: activeFlowRun, updatedAt: activeFlowRun.updatedAt,
          ...(queuedNodeId ? { "nodes.$[target].data.status": "queued" } : {}) },
        ...(queuedNodeId ? { $unset: { "nodes.$[target].data.lastJobId": "" as const, "nodes.$[target].data.lastError": "" as const } } : {}),
      }, { session, ...(queuedNodeId ? { arrayFilters: [{ "target.id": queuedNodeId }] } : {}) });
      const snapshot = options?.snapshot;
      if (!snapshot) return (await write()).modifiedCount === 1;
      return admitFlow(snapshot,activeFlowRun,async session=>{
        // Compare the exact quoted graph and limits, not just the set of active runs.
        filter.edges = snapshot.edges;
        filter.$and = [{nodes:snapshot.nodes}];
        Object.assign(filter,{executionBudget:'executionBudget' in snapshot ? snapshot.executionBudget : {$exists:false}});
        return (await write(session)).modifiedCount===1;
      });
    },
    requestFlowNode: async (canvasId, clerkUserId, flowRunId, nodeId, waitingOn, snapshot) => {
      const col = await canvasProjectsCollection();
      const path = flowPath(flowRunId);
      const owner = { _id: canvasId, ...canvasMemberFilter(clerkUserId), $and: [flowRunnerFilter(clerkUserId, path)],
        [`${path}.flowRunId`]: flowRunId, [`${path}.status`]: 'running', [`${path}.aborted`]: { $ne: true },
        [`${path}.assistantApproval`]: { $exists: false } };
      // Atomic append preserves an in-flight step and deduplicates concurrent clicks.
      const result = await col.updateOne(
        { ...owner, ...reservationFilter(snapshot), 'outputLocks.nodeId': {$ne:nodeId},
          [`${path}.requestedNodeIds`]: { $ne: nodeId },
          nodes: { $elemMatch: { id: nodeId, "data.status": { $nin: ["queued", "running"] } } } },
        { $addToSet: { [`${path}.requestedNodeIds`]: nodeId, [`${path}.waitForNodeIds`]: { $each: waitingOn } },
          $inc: { [`${path}.requestRevision`]: 1 },
          $set: { "nodes.$[target].data.status": "queued", updatedAt: new Date() },
          $unset: { "nodes.$[target].data.lastJobId": "", "nodes.$[target].data.lastError": "" } },
        { arrayFilters: [{ "target.id": nodeId }] },
      );
      if (result.modifiedCount === 1) {
        // An appended producer may resolve the very input that parked this flow.
        const { wakeCanvasFlowWorkerTask } = await import('@/service/worker/task-queue');
        await wakeCanvasFlowWorkerTask({ canvasId: canvasId.toHexString(), clerkUserId, flowRunId })
          .catch(error => console.warn('Canvas request wake failed', error));
        return true;
      }
      return Boolean(await col.findOne({ ...owner, [`${path}.requestedNodeIds`]: nodeId }));
    },
    abortFlowRun: async (canvasId, clerkUserId, flowRunId) => {
      const col = await canvasProjectsCollection();
      const filter = { _id: canvasId, ...canvasMemberFilter(clerkUserId) };
      const project = await col.findOne(filter);
      if (!project) return;
      const target = flowRunId === undefined ? project.activeFlowRun : findFlow(project, flowRunId);
      if (target?.status !== 'running') return;
      const path = flowPath(target.flowRunId);
      const now = new Date();
      // Stop and release pre-queued nodes together. A job with an ID still owns its node.
      const waves = { $reduce: { input: `$${path}.waves`, initialValue: [], in: { $concatArrays: ['$$value', '$$this'] } } };
      const writes = { $setUnion: [
        { $setDifference: [waves, { $ifNull: [`$${path}.waitForNodeIds`, []] }] },
        { $ifNull: [`$${path}.requestedNodeIds`, []] },
      ] };
      await col.updateOne({ ...filter, [`${path}.flowRunId`]: target.flowRunId, [`${path}.status`]: 'running' }, [
        { $set: {
          [`${path}.aborted`]: true, [`${path}.status`]: 'stopped', [`${path}.updatedAt`]: now, updatedAt: now,
          nodes: { $let: { vars: { writes }, in: { $map: { input: '$nodes', as: 'node', in: { $cond: [
            { $and: [{ $in: ['$$node.id', '$$writes'] }, { $eq: ['$$node.data.status', 'queued'] },
              { $not: [{ $ifNull: ['$$node.data.lastJobId', false] }] }] },
            { $mergeObjects: ['$$node', { data: { $mergeObjects: ['$$node.data', {
              status: { $cond: [{ $ne: [{ $trim: { input: { $ifNull: ['$$node.data.outputUrl', ''] } } }, ''] }, 'completed', 'idle'] },
            }] } }] }, '$$node',
          ] } } } } },
        } },
        ...(path === 'activeFlowRun' ? [] : [trimParallelHistory]),
      ]);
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
      const jobs = await col.find({ _id: { $in: jobIds }, canvasId }).toArray();
      // A background flow must detect a lost render even with the editor closed.
      return Promise.all(jobs.map(async job => job.modelId === 'ffmpeg:sequence' && job.status === 'queued'
        ? await pollSingleCanvasJobById(job._id) ?? job : job));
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
      const path = flowPath(flowRunId);
      const res = await col.updateOne(
        {
          _id: canvasId,
          $and: [canvasMemberFilter(clerkUserId), flowRunnerFilter(clerkUserId, path)],
          [`${path}.flowRunId`]: flowRunId,
          [`${path}.status`]: 'running',
          [`${path}.aborted`]: { $ne: true },
          $or: [
            { [`${path}.stepLockUntil`]: null },
            { [`${path}.stepLockUntil`]: { $lte: now } },
          ],
        },
        { $set: { [`${path}.stepLockUntil`]: new Date(now.getTime() + FLOW_STEP_LOCK_MS) } },
      );
      return res.modifiedCount === 1;
    },
    now: () => new Date(),
  };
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

// Single-node Run observes unavailable inputs without requesting their generation.
// Returns null when all wired outputs are current, so the caller submits right away.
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
  const runs = runningFlows(project);
  const waitingOn = busyUpstreamModelIds(project.nodes, project.edges, params.nodeId, runs);
  const writes = runs.map(run => ({ run, ids: new Set(flowWriteIds(run)) }));
  // Prefer an existing reservation, then the producer, then a flow observing this input.
  const active = writes.find(({ ids }) => ids.has(target.id))?.run ??
    writes.find(({ ids }) => waitingOn.some(id => ids.has(id)))?.run ??
    runs.find(run => run.waitForNodeIds?.includes(target.id)) ??
    runs.find(run => (run.runnerUserId ?? project.clerkUserId) === params.clerkUserId);
  if (runs.some(run => run.assistantApproval)) return {ok:false,error:'Assistant-approved scope is locked. Wait for it to finish.'};
  // A manual retry pays separately; a failed reservation must not inherit its payer.
  if (!waitingOn.length && active?.failedNodeIds.includes(target.id) &&
      !isBusyStatus(target.data.status)) return null;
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
    const accepted = await resolved.requestFlowNode(canvasObjectId, params.clerkUserId, active.flowRunId, params.nodeId, externalUpstream, project);
    if (!accepted) return { ok: false, error: "工作流狀態已變更，請重新執行" };
    const updated = await resolved.findCanvasProject(canvasObjectId, params.clerkUserId);
    return { ok: true, activeFlowRun: lookup(updated, active.flowRunId) ?? active, waitingOn };
  }
  if (waitingOn.length === 0) return null;
  const started = await startCanvasFlowRun(
    { clerkUserId: params.clerkUserId, canvasId: params.canvasId, nodeIds: [...waitingOn, params.nodeId], rerunNodeIds: [params.nodeId], waitForNodeIds: waitingOn, queueNodeId: params.nodeId },
    resolved,
  );
  if (!started.ok) {
    const latest = await resolved.findCanvasProject(canvasObjectId, params.clerkUserId);
    const current = latest && runningFlows(latest).find(run => !run.assistantApproval &&
      (run.runnerUserId ?? latest.clerkUserId) === params.clerkUserId && flowWriteIds(run).includes(params.nodeId));
    if (current) {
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
  retries = 3,
): Promise<
  | { ok: true; activeFlowRun: CanvasFlowRunState }
  | { ok: false; error: string; budgetIssue?: CanvasBudgetIssue }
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
  const runs = runningFlows(project);
  if (runs.length && (!params.nodeIds || runs.some(run => run.assistantApproval || run.flowRunId.startsWith('flow-full-')))) {
    return { ok: false, error: "這張畫布已有工作流正在執行中，請先等待完成或停止後再試" };
  }

  let waves: string[][];
  const waitFor = new Set(params.waitForNodeIds ?? []);
  try {
    waves = computeExecutionWaves(project.nodes, project.edges);
    if (params.nodeIds) {
      // Observe external inputs without expanding the paid execution scope.
      const scope = new Set(params.nodeIds);
      const unavailable = unavailableOutputIds(project.nodes, runs);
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
  const prefix = project.activeFlowRun?.status === 'running' ? 'parallel' : params.nodeIds ? 'flow' : 'flow-full';
  const flowRunId = `${prefix}-${crypto.randomUUID()}`;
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
  const planned = new Set(flowWriteIds(activeFlowRun));
  if (runs.some(run => flowWriteIds(run).some(id => planned.has(id))) ||
      project.nodes.some(node => planned.has(node.id) && isBusyStatus(node.data.status))) {
    return { ok: false, error: '選取範圍內已有節點正在排隊或執行中' };
  }
  if (project.outputLocks?.some(lock=>planned.has(lock.nodeId) && nodeWillRun(project.nodes.find(n=>n.id===lock.nodeId),activeFlowRun))) {
    return {ok:false,error:lockedOutputMessage};
  }
  let started;
  try {
    started = await resolved.setActiveFlowRun(canvasObjectId, params.clerkUserId, activeFlowRun,
      { queueNodeId: params.queueNodeId, snapshot: project });
  } catch (error) {
    if (error instanceof AdmissionError) return {ok:false,error:error.message,budgetIssue:error.issue};
    throw error;
  }
  if (started === false) {
    // A concurrent group may have won the primary slot. Recheck reservations before retrying.
    if (params.nodeIds && retries > 0) return startCanvasFlowRun(params, deps, retries - 1);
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
  params: { clerkUserId: string; canvasId: string; flowRunId?: string },
  deps?: Partial<CanvasFlowWorkerDeps>,
): Promise<void> {
  if (!ObjectId.isValid(params.canvasId)) return;
  const resolved = { ...defaultFlowDeps(), ...deps };
  await resolved.abortFlowRun(new ObjectId(params.canvasId), params.clerkUserId, params.flowRunId);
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
  const run = lookup(project, flowRunId);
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
  const ownedRun = lookup(owned, flowRunId);
  if (owned && ownedRun?.status === "running" && ownedRun.requestedNodeIds?.length) {
    // Only the step owner changes waves. Requests survive navigation and a concurrent save.
    const planned = new Set(ownedRun.waves.flat());
    // A formerly obsolete observer may already be behind the wave cursor.
    const requested = new Set(ownedRun.requestedNodeIds);
    const promoted = new Set(ownedRun.waitForNodeIds?.filter(id => requested.has(id)));
    if (promoted.size) {
      ownedRun.waves = ownedRun.waves.map(wave => wave.filter(id => !promoted.has(id)));
      ownedRun.settledNodeIds = (ownedRun.settledNodeIds ?? []).filter(id => !promoted.has(id));
    }
    const additions = ownedRun.requestedNodeIds.filter(id => !planned.has(id) || promoted.has(id));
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
    const current = lookup(await resolved.findCanvasProject(canvasObjectId, clerkUserId), flowRunId);
    if (current?.status === "running" && current.flowRunId === flowRunId &&
        (current.requestRevision !== ownedRun.requestRevision ||
          current.stepLockUntil?.getTime() !== ownedRun.stepLockUntil?.getTime())) {
      return { outcome: "requeue", delayMs: 3_000, stage: "flow_changed" };
    }
    return { outcome: "completed", stage: "flow_aborted" };
  };
  // A watched job belongs to another run. Its failure is a blocker, not our failure.
  const watched = new Set(ownedRun.waitForNodeIds);
  const { canvasIssueCode } = await import('@/service/canvas/core/execution-issue');
  const { UPSTREAM_FAILED_ERROR } = await import('@/service/canvas/core/orphan-busy');
  const creditFailure = (lastError?: string) => canvasIssueCode({ lastError }) === 'INSUFFICIENT_CREDIT';
  const failedSet = new Set(ownedRun.failedNodeIds.filter(id => !watched.has(id)));
  const settled = new Set(ownedRun.settledNodeIds);
  const byId = new Map(owned.nodes.map(node => [node.id, node]));
  const upstreamIds = new Set(owned.edges.map(edge => edge.source));
  // A previous preview is not evidence of a successful retry. Failed writes
  // and their skipped descendants require a new, explicitly requested run.
  const skipped = new Set(ownedRun.blockedNodeIds);
  for (const id of failedSet) {
    if (creditFailure(byId.get(id)?.data.lastError)) ownedRun.creditBlocked = true;
  }
  const pending = new Set(ownedRun.waves.slice(ownedRun.waveIndex).flat()
    .filter(id => !settled.has(id) && !failedSet.has(id) && !skipped.has(id)));
  let blocked = false;
  let publishedSettlements = ownedRun.settledNodeIds?.length ?? 0;
  const active = new Map<string, string>();
  const deferred = new Set<string>();
  const record = (job: CanvasJob) => {
    const jobId = job._id.toHexString();
    if (watched.has(job.nodeId) && (!pending.has(job.nodeId) || job.status === 'failed')) return;
    if (job.status === "completed") {
      // A forced rerun can leave an unmarked preview. Keep tracking the job until
      // its file is published, unless a newer job has already taken over.
      const data = byId.get(job.nodeId)?.data;
      if (data && upstreamIds.has(job.nodeId) &&
          (job.outputUrl ? data.outputUrl !== job.outputUrl : isOutputStale(data)) &&
          !isNewerJob(data.lastJobId, jobId)) {
        active.set(job.nodeId, jobId);
        return;
      }
      if (ownedRun.waitForNodeIds?.includes(job.nodeId)) return;
    }
    if (isBusyStatus(job.status)) active.set(job.nodeId, jobId);
    else {
      pending.delete(job.nodeId);
      if (job.status === "failed") {
        failedSet.add(job.nodeId);
        if (creditFailure(job.error ?? byId.get(job.nodeId)?.data.lastError)) ownedRun.creditBlocked = true;
      } else settled.add(job.nodeId);
    }
  };
  // Poll the whole frontier, including jobs from deeper branches and fused followers.
  const ids = ownedRun.activeWaveJobIds.filter(id => ObjectId.isValid(id)).map(id => new ObjectId(id));
  if (ids.length) {
    const jobs = await resolved.findCanvasJobsByIds(canvasObjectId, clerkUserId, ids);
    jobs.forEach(record);
  }

  // Re-evaluate after cached outputs, recovered jobs, or synchronous submissions settle.
  while (pending.size > active.size + deferred.size) {
    const fresh = await resolved.findCanvasProject(canvasObjectId, clerkUserId);
    const freshRun = lookup(fresh, flowRunId);
    if (!fresh || !freshRun || (freshRun.runnerUserId ?? fresh.clerkUserId) !== clerkUserId || freshRun.aborted || freshRun.status !== 'running') {
      return { outcome: "completed", stage: "flow_aborted" };
    }

    const before = pending.size;
    const plan = planFrontier(fresh, ownedRun, pending, failedSet, active, deferred);
    blocked = plan.blocked;
    for (const id of plan.skipped) {
      if (!pending.delete(id)) continue;
      skipped.add(id);
      deferred.delete(id);
      // Keep existing previews and their receipts intact. Only mark unstarted cards.
      const node = fresh.nodes.find(n => n.id === id);
      if (node && needsOutput(node) && !node.data.outputUrl && !node.data.lastJobId &&
          (!node.data.status || node.data.status === 'idle' || node.data.status === 'queued')) {
        await resolved.markNodeFailed(canvasObjectId, clerkUserId, id, UPSTREAM_FAILED_ERROR);
      }
    }
    if (skipped.size) ownedRun.blockedNodeIds = [...skipped];
    const runnableIds = plan.runnable;
    for (const id of plan.reusable) {
      active.delete(id);
      pending.delete(id);
      settled.add(id);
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

    // Publish released reservations under the same lease before downstream preflight.
    // A restart can then distinguish a settled writer from an old cached preview.
    if (settled.size !== publishedSettlements) {
      const saved = await resolved.setActiveFlowRun(canvasObjectId, clerkUserId, {
        ...ownedRun, settledNodeIds: [...settled], failedNodeIds: [...failedSet],
        activeWaveJobIds: [...active.values()], updatedAt: resolved.now(),
      }, { onlyIfRunningFlowId: flowRunId, expectedLease: ownedRun.stepLockUntil });
      if (saved === false) return saveConflict();
      publishedSettlements = settled.size;
    }

    // Submit only ready steps. Fused FFmpeg jobs pre-charge followers and fail them with the head.
    const submitOne = (nodeId: string) =>
      resolved.submitNodeQueued({ clerkUserId, canvasId: task.targetId, nodeId, flowRunId });
    // Each approved submission CASes a fresh graph snapshot; avoid racing our own node claims.
    const limit = ownedRun.assistantApproval ? 1 : SUBMIT_CONCURRENCY;
    for (let offset = 0; offset < toSubmit.length; offset += limit) {
      // Do not start another batch after cancellation or lease takeover.
      const latest = lookup(await resolved.findCanvasProject(canvasObjectId, clerkUserId), flowRunId);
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
        // An input changed after the scheduler read it. Retry on the next tick.
        else if (res.upstreamPending) deferred.add(batch[index]!);
        else {
          const nodeId = batch[index]!;
          pending.delete(nodeId);
          failedSet.add(nodeId);
          if (('code' in res && res.code === 'INSUFFICIENT_CREDIT') || creditFailure(res.error)) ownedRun.creditBlocked = true;
          await resolved.markNodeFailed(canvasObjectId, clerkUserId, nodeId, res.error);
        }
      }
    }
  }

  if (pending.size || active.size) {
    // Keep the legacy progress cursor at the earliest unfinished wave.
    const waveIndex = ownedRun.waves.findIndex(wave => wave.some(id => pending.has(id)));
    const nextRun: CanvasFlowRunState = {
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
      ...frontierPoll(active.size, blocked, waveIndex),
      progress: Math.min(95, Math.round((1 - pending.size / ownedRun.waves.flat().length) * 100)),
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
    settledNodeIds: [...settled],
    failedNodeIds: [...failedSet],
    ...(failedSet.size > 0 ? { error: ownedRun.creditBlocked ? 'INSUFFICIENT_CREDIT' : `${failedSet.size} 個節點執行失敗` } : {}),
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
