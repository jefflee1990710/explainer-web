import { isDeepStrictEqual } from 'node:util';
import { ObjectId, type ClientSession } from 'mongodb';
import { nodeClaimFilter, type ApprovedGraph } from './flow-claim';
import { checkCanvasBudget, rejectUnboundedCharge } from './budget';
import { reservedUsd } from '../flow/reservations';
import { confirmedInputs, pendingWrites, scheduledWriters } from '../flow/upstream';
import { needsOutput } from '@/service/canvas/core/upstream';
import { isGenerationInputPatch, markStaleOutputs } from '../../core/stale-outputs';
import { runningFlows } from '@/service/canvas/core/active-flows';
import { canvasJobsCollection, canvasProjectsCollection, usersCollection } from '@/dao';
import { getClientPromise, getDb } from '@/dao/mongo';
import { reframeGraphVersion } from '../reframe-snapshot';
import type { CameraV1 } from '../../core/depth-reframe';
import type { ReframeQuote } from '../../use-cases/reframe-quote';
import type { CanvasJob, CanvasProject } from '@/model/canvas';
import { canvasMemberFilter } from '@/service/canvas/sharing/access';
import type { CanvasSpend } from '@/service/billing/canvas-receipt';
import { applyTrialSpend, resolveUserUsdBalance } from '@/service/billing/credit-balance';
import { walletConcurrencyFilter } from '@/service/billing/credits';
import { hasUnlimitedCredits } from '@/service/billing/unlimited-credits';
import { toUsdUnits } from '@/service/billing/usd';
import { recordConsumeCommission } from '@/service/affiliate/engine';

export type SubmissionTransaction = {
  findJob(): Promise<CanvasJob | null>;
  claim(): Promise<boolean>;
  checkBudget(): Promise<void>;
  debit(): Promise<void>;
  insert(job: CanvasJob): Promise<void>;
};
type Transact = <T>(work: (tx: SubmissionTransaction) => Promise<T>) => Promise<T>;

// Claim, wallet debit and the recoverable queued job have one commit point.
export async function commitCanvasSubmission(job: CanvasJob, transact: Transact): Promise<boolean> {
  return transact(async (tx) => {
    const existing = await tx.findJob();
    if (existing) {
      if (existing.clerkUserId !== job.clerkUserId || !existing.canvasId.equals(job.canvasId) || existing.nodeId !== job.nodeId || existing.flowRunId !== job.flowRunId) throw new Error('Submission identity mismatch');
      return true;
    }
    if (!await tx.claim()) return false;
    await tx.checkBudget();
    await tx.debit();
    await tx.insert(job);
    return true;
  });
}

export type UpstreamSnapshot = Pick<CanvasProject, 'nodes' | 'edges'> & {
  outdatedInputs?: import('@/service/canvas/core/upstream').OutdatedInputs;
  reframe?: { graphVersion: string; digest: string; camera: CameraV1; cameraSources: { originalImage:string; depthMap:string; derivedFrom?:string } };
};
type SubmissionState = UpstreamSnapshot & Pick<CanvasProject, 'activeFlowRun' | 'parallelFlowRuns'>;
export class UpstreamChangedError extends Error {}

// Use the transaction's live indices and preview URLs before the claim marks the node busy.
export function reframeStaleFields(live: Pick<CanvasProject, 'nodes' | 'edges'>, nodeId: string,
  { camera, cameraSources }: Pick<NonNullable<UpstreamSnapshot['reframe']>, 'camera' | 'cameraSources'>) {
  const data = live.nodes.find(n => n.id === nodeId)?.data;
  const fields: Record<string, string> = {};
  if (!data || !isGenerationInputPatch(data, { toolParams: { ...data.toolParams, camera, cameraSources } })) return fields;
  const stale = new Set(markStaleOutputs(live.nodes, live.edges, [nodeId]).staleIds);
  live.nodes.forEach(({ id, data }, i) => {
    if (stale.has(id) && data.outputUrl) fields[`nodes.${i}.data.staleOutputUrl`] = data.outputUrl;
  });
  return fields;
}

// Duration probes can take seconds. Only this job's wires and inputs should
// invalidate its snapshot; other branches can keep advancing.
export function assertCurrentUpstream(expected: UpstreamSnapshot, live: SubmissionState, nodeId: string, flowRunId?: string) {
  const runs = runningFlows(live);
  const run = runs.find(item => item.flowRunId === flowRunId);
  const reserved = scheduledWriters(runs);
  const consent = run?.assistantApproval ? undefined : run?.outdatedApprovals?.find(entry => entry.nodeId === nodeId)?.inputs;
  const approved = confirmedInputs(live.nodes, live.edges, nodeId, reserved, expected.outdatedInputs);
  if ((flowRunId && (!run || !pendingWrites(run).has(nodeId))) ||
      (expected.outdatedInputs && (!approved || (flowRunId && !isDeepStrictEqual(consent, approved))))) {
    throw new UpstreamChangedError('上游已排程或授權已變更');
  }
  const current = new Map(live.nodes.map(node => [node.id, node]));
  if (!isDeepStrictEqual(expected.edges, live.edges) || expected.nodes.some(({ id, data }) => {
    const source = current.get(id);
    if (!source || reserved.has(id) || (needsOutput(source) && !approved?.some(input => input.id === id))) return true;
    const next = source.data;
    // A preview can become stale without its URL changing during preflight.
    return next.lastJobId !== data.lastJobId ||
      next.staleOutputUrl !== data.staleOutputUrl ||
      next.outputUrl !== data.outputUrl || next.text !== data.text || next.mediaUrl !== data.mediaUrl;
  })) throw new UpstreamChangedError('上游輸出已變更，等待最新版本');
}

export async function persistCanvasSubmission(job: CanvasJob, approvedGraph?: ApprovedGraph, upstream?: UpstreamSnapshot): Promise<boolean> {
  const client = await getClientPromise();
  const [projects, jobs, users] = await Promise.all([canvasProjectsCollection(), canvasJobsCollection(), usersCollection()]);
  job.spendEventKey = `canvas:${job._id.toHexString()}`;
  let billed = false;
  let heldWalletUsd = 0;
  const context = (session: ClientSession): SubmissionTransaction => ({
    findJob: () => jobs.findOne({_id:job._id}, {session}),
    claim: async () => {
      const reframe = upstream?.reframe;
      let staleFields: Record<string, string> = {};
      if (reframe) {
        // Reading the dependency graph and writing this project in the same transaction
        // fences concurrent edits, including same-size replacement and nested settings.
        const live = await projects.findOne({ _id:job.canvasId, ...canvasMemberFilter(job.clerkUserId) }, { session });
        if (!live || reframeGraphVersion(live,job.nodeId) !== reframe.graphVersion) throw new UpstreamChangedError('取景內容已變更');
        staleFields = reframeStaleFields(live, job.nodeId, reframe);
        const quotes = (await getDb()).collection<ReframeQuote>('canvas_reframe_quotes');
        const consumed = await quotes.deleteOne({ _id:job._id, user:job.clerkUserId, digest:reframe.digest,
          'input.nodeId':job.nodeId, 'input.canvasId':job.canvasId.toHexString(), costUsd:job.chargedUsd,
          expiresAt:{ $gt:new Date() } }, { session });
        if (consumed.deletedCount !== 1) throw new Error('取景報價已過期');
      }
      const result = await projects.updateOne({
        _id:job.canvasId, ...canvasMemberFilter(job.clerkUserId),
        ...nodeClaimFilter(job.nodeId, job.clerkUserId, job.flowRunId, approvedGraph),
        // An earlier tab may already have replaced this draft since the quote.
        ...(typeof job.inputSnapshot?.sourceDraftJobId === 'string' ? {
          $and: [{nodes: {$elemMatch: {id:job.nodeId, 'data.lastJobId':job.inputSnapshot.sourceDraftJobId}}}],
        } : {}),
      }, {$set:{'nodes.$.data.status':'queued','nodes.$.data.lastJobId':job._id.toHexString(),'nodes.$.data.lastCostUsd':job.chargedUsd,updatedAt:job.updatedAt,
        ...staleFields,
        ...(reframe ? { 'nodes.$.data.toolParams.camera':reframe.camera, 'nodes.$.data.toolParams.cameraSources':reframe.cameraSources } : {}),
      }}, {session});
      if (reframe && result.modifiedCount !== 1) throw new UpstreamChangedError('取景節點已變更');
      return result.modifiedCount === 1;
    },
    checkBudget: async () => {
      // Reuse the transaction's pre-debit read. Throwing rolls back the claim too.
      const project = await projects.findOne<SubmissionState & { executionBudget?: unknown }>({_id:job.canvasId}, {
        session, projection: {
          executionBudget: 1,
          ...(upstream ? {
            edges: { $filter: { input: '$edges', as: 'e', cond: { $eq: ['$$e.target', { $literal: job.nodeId }] } } },
            nodes: { $filter: { input: '$nodes', as: 'n', cond: { $in: ['$$n.id', { $literal: upstream.nodes.map(n => n.id) }] } } },
            activeFlowRun: 1, parallelFlowRuns: 1,
          } : {}),
        },
      });
      if (!project) throw new Error('Canvas missing during submission');
      if (upstream) assertCurrentUpstream(upstream, project, job.nodeId, job.flowRunId);
      const held = job.chargedUsd || job.tokenCapUsd ? await reservedUsd(job.clerkUserId,job.canvasId,session,job) : {wallet:0,canvas:0};
      heldWalletUsd = held.wallet;
      await checkCanvasBudget(project.executionBudget,{...job,chargedUsd:job.tokenCapUsd ?? job.chargedUsd},jobs,session,held.canvas);
    },
    debit: async () => { billed = await debitWallet(users,session,job.clerkUserId,job.chargedUsd,new Date(),`canvas:${job._id.toHexString()}`,heldWalletUsd); },
    insert: async (value) => { await jobs.insertOne(value,{session}); },
  });
  // Standalone Mongo fails closed; no debit or claim is written outside this transaction.
  const accepted=await client.withSession((session)=>session.withTransaction(()=>{ billed = false; return commitCanvasSubmission(job,(work)=>work(context(session))); },{
    readConcern:{level:'snapshot'},writeConcern:{w:'majority'},
  }));
  if (accepted && billed) {
    try { await recordConsumeCommission(job.clerkUserId,job.chargedUsd,job.spendEventKey); }
    catch (error) { console.error('affiliate consume commission failed',error); }
  }
  return accepted;
}

async function debitWallet(users: Awaited<ReturnType<typeof usersCollection>>, session: ClientSession, clerkUserId:string, cost:number, now:Date, spendEventKey:string, heldUsd:number) {
  if (cost <= 0) return false;
  const user = await users.findOne({clerkUserId}, {session});
  if (!user) throw new Error('USD Credit 餘額不足，無法扣款');
  if (hasUnlimitedCredits(user.email)) return false;
  const balance = resolveUserUsdBalance(user);
  const next = applyTrialSpend(balance, cost, user.trialExpiresAt, now);
  if (toUsdUnits(balance.creditUsd) < toUsdUnits(applyTrialSpend(balance,cost+heldUsd,user.trialExpiresAt,now).paidSpentUsd)) throw new Error('USD Credit 餘額不足，無法扣款');
  const { trialSpentUsd, paidSpentUsd, ...wallet } = next;
  const result = await users.updateOne(walletConcurrencyFilter(user), {$set:{
    ...wallet,creditMigratedAt:user.creditMigratedAt ?? now,updatedAt:now,
  }}, {session});
  if (result.modifiedCount !== 1) throw new Error('Wallet changed during submission');
  await (await getDb()).collection<CanvasSpend>('canvas_spend_receipts').insertOne({
    _id: spendEventKey,
    clerkUserId, chargedUsd: cost, trialSpentUsd, paidSpentUsd,
    trialExpiresAt: user.trialExpiresAt, createdAt: now, refundedUsd: 0,
  }, { session });
  return true;
}

// A limit may be enabled while an initially unbounded text job is in flight.
export async function settleCanvasTextCharge(job:CanvasJob, cost:number) {
  if (!Number.isFinite(cost) || cost < 0) throw new Error('無法確認文字收費');
  const spendEventKey = `canvas:${job._id.toHexString()}`;
  if (!cost) return spendEventKey;
  const [client, projects, jobs, users] = await Promise.all([getClientPromise(),canvasProjectsCollection(),canvasJobsCollection(),usersCollection()]);
  const billed = await client.withSession(session => session.withTransaction(async () => {
    // Serialize with both limit edits and other submissions without changing graph timestamps.
    const project = await projects.findOneAndUpdate({_id:job.canvasId},{$set:{budgetSettlementId:new ObjectId()}},
      {session,projection:{executionBudget:1},returnDocument:'after'});
    if (!project) throw new Error('找不到畫布專案');
    const budget = 'executionBudget' in project ? project.executionBudget : undefined;
    const held = await reservedUsd(job.clerkUserId,job.canvasId,session,job);
    if (job.tokenCapUsd === undefined) rejectUnboundedCharge(budget);
    else {
      if (cost > job.tokenCapUsd) throw new Error('文字收費超過預留上限');
      await checkCanvasBudget(budget,{...job,chargedUsd:cost},jobs,session,held.canvas);
    }
    const result = await jobs.updateOne({_id:job._id,canvasId:job.canvasId,clerkUserId:job.clerkUserId,
      status:{$in:['queued','running']},refundedAt:{$exists:false},chargedUsd:0},{$set:{chargedUsd:cost,spendEventKey}}, {session});
    if (result.modifiedCount !== 1) throw new Error('文字任務已結算或取消');
    return debitWallet(users,session,job.clerkUserId,cost,new Date(),spendEventKey,held.wallet);
  },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'}}));
  if (billed) {
    try { await recordConsumeCommission(job.clerkUserId,cost,spendEventKey); }
    catch (error) { console.error('affiliate consume commission failed',error); }
  }
  return spendEventKey;
}
