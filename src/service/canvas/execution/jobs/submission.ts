import { type ClientSession } from 'mongodb';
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
        ...(approvedGraph ? {edges:approvedGraph.edges, $expr: {$eq: ['$nodes', {$literal:approvedGraph.nodes}]}} : {}),
        nodes: {$elemMatch:{id:job.nodeId,$or:[{'data.status':{$nin:['queued','running']}},{'data.status':'queued','data.lastJobId':{$exists:false}}]}},
        ...(job.flowRunId ? {'activeFlowRun.flowRunId':job.flowRunId,'activeFlowRun.status':'running','activeFlowRun.aborted':{$ne:true},
          $and:[{$or:[{'activeFlowRun.runnerUserId':job.clerkUserId},{'activeFlowRun.runnerUserId':{$exists:false},clerkUserId:job.clerkUserId}]}]} : {}),
      }, {$set:{'nodes.$.data.status':'queued','nodes.$.data.lastJobId':job._id.toHexString(),'nodes.$.data.lastCostUsd':job.chargedUsd,updatedAt:job.updatedAt}}, {session});
      return result.modifiedCount === 1;
    },
    debit: async () => {
      billed = false;
      if (job.chargedUsd <= 0) return;
      const user = await users.findOne({clerkUserId:job.clerkUserId}, {session});
      if (!user) throw new Error('USD Credit 餘額不足，無法扣款');
      if (hasUnlimitedCredits(user.email)) return;
      const balance=resolveUserUsdBalance(user);
      if (toUsdUnits(balance.creditUsd)<toUsdUnits(job.chargedUsd)) throw new Error('USD Credit 餘額不足，無法扣款');
      const result=await users.updateOne(walletConcurrencyFilter(user),{$set:{...applySpendUsd(balance,job.chargedUsd),creditMigratedAt:user.creditMigratedAt ?? job.createdAt,updatedAt:job.createdAt}},{session});
      if (result.modifiedCount!==1) throw new Error('Wallet changed during submission');
      billed = true;
    },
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
