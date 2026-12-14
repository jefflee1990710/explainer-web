import { ObjectId, type ClientSession } from 'mongodb';
import { checkCanvasBudget, rejectUnboundedCharge } from './budget';
import { canvasJobsCollection, canvasProjectsCollection, usersCollection } from '@/dao';
import { getClientPromise } from '@/dao/mongo';
import type { CanvasJob, CanvasProject } from '@/model/canvas';
import { canvasMemberFilter } from '@/service/canvas/sharing/access';
import { applySpendUsd, resolveUserUsdBalance } from '@/service/billing/credit-balance';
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
      if (existing.clerkUserId !== job.clerkUserId || !existing.canvasId.equals(job.canvasId) || existing.nodeId !== job.nodeId) throw new Error('Submission identity mismatch');
      return true;
    }
    if (!await tx.claim()) return false;
    await tx.checkBudget();
    await tx.debit();
    await tx.insert(job);
    return true;
  });
}

export async function persistCanvasSubmission(job: CanvasJob, approvedGraph?: Pick<CanvasProject, 'nodes' | 'edges'>): Promise<boolean> {
  const client = await getClientPromise();
  const [projects, jobs, users] = await Promise.all([canvasProjectsCollection(), canvasJobsCollection(), usersCollection()]);
  job.spendEventKey = `canvas:${job._id.toHexString()}`;
  let billed = false;
  const context = (session: ClientSession): SubmissionTransaction => ({
    findJob: () => jobs.findOne({_id:job._id}, {session}),
    claim: async () => {
      const result = await projects.updateOne({
        _id:job.canvasId, ...canvasMemberFilter(job.clerkUserId),
        // Serialize the debit with a concurrent owner lock on this node.
        'outputLocks.nodeId': {$ne:job.nodeId},
        ...(approvedGraph ? {edges:approvedGraph.edges, $expr: {$eq: ['$nodes', {$literal:approvedGraph.nodes}]}} : {}),
        nodes: {$elemMatch:{id:job.nodeId,$or:[{'data.status':{$nin:['queued','running']}},{'data.status':'queued','data.lastJobId':{$exists:false}}]}},
        ...(job.flowRunId ? {'activeFlowRun.flowRunId':job.flowRunId,'activeFlowRun.status':'running','activeFlowRun.aborted':{$ne:true},
          $and:[{$or:[{'activeFlowRun.runnerUserId':job.clerkUserId},{'activeFlowRun.runnerUserId':{$exists:false},clerkUserId:job.clerkUserId}]}]} : {}),
      }, {$set:{'nodes.$.data.status':'queued','nodes.$.data.lastJobId':job._id.toHexString(),'nodes.$.data.lastCostUsd':job.chargedUsd,updatedAt:job.updatedAt}}, {session});
      return result.modifiedCount === 1;
    },
    checkBudget: async () => {
      const project = await projects.findOne<{executionBudget?:unknown}>({_id:job.canvasId}, {session,projection:{executionBudget:1}});
      if (!project) throw new Error('Canvas missing during submission');
      await checkCanvasBudget(project.executionBudget,job,jobs,session);
    },
    debit: async () => { billed = await debitWallet(users,session,job.clerkUserId,job.chargedUsd,job.createdAt); },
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

async function debitWallet(users: Awaited<ReturnType<typeof usersCollection>>, session: ClientSession, clerkUserId:string, cost:number, now:Date) {
  if (cost <= 0) return false;
  const user = await users.findOne({clerkUserId}, {session});
  if (!user) throw new Error('USD Credit 餘額不足，無法扣款');
  if (hasUnlimitedCredits(user.email)) return false;
  const balance = resolveUserUsdBalance(user);
  if (toUsdUnits(balance.creditUsd) < toUsdUnits(cost)) throw new Error('USD Credit 餘額不足，無法扣款');
  const result = await users.updateOne(walletConcurrencyFilter(user), {$set:{
    ...applySpendUsd(balance,cost),creditMigratedAt:user.creditMigratedAt ?? now,updatedAt:now,
  }}, {session});
  if (result.modifiedCount !== 1) throw new Error('Wallet changed during submission');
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
    rejectUnboundedCharge((project as CanvasProject & {executionBudget?:unknown}).executionBudget);
    const result = await jobs.updateOne({_id:job._id,canvasId:job.canvasId,clerkUserId:job.clerkUserId,
      status:{$in:['queued','running']},refundedAt:{$exists:false},chargedUsd:0},{$set:{chargedUsd:cost,spendEventKey}}, {session});
    if (result.modifiedCount !== 1) throw new Error('文字任務已結算或取消');
    return debitWallet(users,session,job.clerkUserId,cost,new Date());
  },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'}}));
  if (billed) {
    try { await recordConsumeCommission(job.clerkUserId,cost,spendEventKey); }
    catch (error) { console.error('affiliate consume commission failed',error); }
  }
  return spendEventKey;
}
