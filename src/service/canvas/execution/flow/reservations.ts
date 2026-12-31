import { ObjectId, type ClientSession } from 'mongodb';
import { canvasJobsCollection, canvasProjectsCollection, usersCollection } from '@/dao';
import { getDb } from '@/dao/mongo';
import type { CanvasFlowRunState, CanvasProject } from '@/model/canvas';
import type { CanvasBudgetIssue } from '@/model/canvas-budget';
import { addUsd, subUsd } from '@/service/billing/usd';
import { executionBudget } from '@/service/canvas-agent/planning-budget';
import { findFlow } from '../../core/active-flows';
import { pendingWrites } from './upstream';
import { budgetIssue, outstandingUsd, type FlowQuote } from './spending';

export class AdmissionError extends Error {
  constructor(readonly issue: CanvasBudgetIssue) { super(issue.unbounded ? '無法確認工作流收費上限' : 'USD Credit 餘額不足或超過畫布預算'); }
}

// Only active runs own holds. A stop, failed task or deleted canvas releases them
// without touching credits; stale index entries are collected on the next read.
type Hold = { _id:string; payer:string; canvasId:ObjectId };
let indexed: Promise<unknown> | undefined;
async function holds() {
  const collection = (await getDb()).collection<Hold>('canvas_flow_holds');
  indexed ??= collection.createIndexes([{key:{payer:1}},{key:{canvasId:1}}]).catch(error=>{ indexed=undefined; throw error; });
  await indexed;
  return collection;
}
export async function reservedUsd(payer:string | null,canvasId:ObjectId,session?:ClientSession,exclude?:{flowRunId?:string;nodeId:string}) {
  const [index,projects,jobs] = await Promise.all([holds(),canvasProjectsCollection(),canvasJobsCollection()]);
  let wallet=0,canvas=0;
  for await (const hold of index.find(payer === null ? {canvasId} : {$or:[{payer},{canvasId}]},{session})) {
    const project=await projects.findOne({_id:hold.canvasId},{session,projection:{activeFlowRun:1,parallelFlowRuns:1}});
    const run=project && findFlow(project,hold._id);
    if (!run?.spendingCaps || run.aborted || run.status!=='running') {
      if (session) await index.deleteOne({_id:hold._id},{session});
      continue;
    }
    const pending=pendingWrites(run);
    const costs=run.spendingCaps.filter(c=>pending.has(c.nodeId) && !(exclude?.flowRunId===hold._id && exclude.nodeId===c.nodeId));
    const receipts=await jobs.find({canvasId:hold.canvasId,flowRunId:hold._id},{session,projection:{nodeId:1,status:1,chargedUsd:1}}).toArray();
    const held=outstandingUsd(costs,receipts);
    if(hold.payer===payer)wallet=addUsd(wallet,held);
    if(hold.canvasId.equals(canvasId))canvas=addUsd(canvas,held);
  }
  return {wallet,canvas};
}

// The caller installs the run in this same transaction. Writing the payer fences
// simultaneous admissions on different canvases, even for a zero-debit first job.
export async function reserveFlow(project:CanvasProject,run:CanvasFlowRunState,quote:FlowQuote,session:ClientSession) {
  const payer=run.runnerUserId!;
  const [users,jobs,index]=await Promise.all([usersCollection(),canvasJobsCollection(),holds()]);
  const user=await users.findOneAndUpdate({clerkUserId:payer},{$set:{canvasAdmissionId:new ObjectId()}},{session,returnDocument:'after'});
  if(!user)throw new Error('找不到付款帳戶');
  const budget='executionBudget' in project ? project.executionBudget : undefined;
  const held=await reservedUsd(payer,project._id,session);
  let spent=held.canvas;
  if (budget) for await(const job of jobs.find({canvasId:project._id,refundedAt:{$exists:false}},{session,projection:{chargedUsd:1}})) {
    if (!Number.isFinite(job.chargedUsd) || job.chargedUsd<0)throw new Error('無法確認歷史收費');
    spent=addUsd(spent,job.chargedUsd);
  }
  const limits=executionBudget(user,budget,spent);
  if(limits.walletUsd!=='unlimited')limits.walletUsd=Math.max(0,subUsd(limits.walletUsd,held.wallet));
  const issue=budgetIssue(quote,limits);
  if(issue)throw new AdmissionError(issue);
  if(quote.requiredUsd>0)await index.insertOne({_id:run.flowRunId,payer,canvasId:project._id},{session});
}
