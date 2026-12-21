import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId, type ClientSession, type Collection } from 'mongodb';
import type { CanvasJob } from '@/model/canvas';
import { checkCanvasBudget, parseCanvasBudget } from './budget';
import { commitCanvasSubmission } from './submission';
import { dispatchQueuedCanvasJobById } from './dispatch';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import type { CanvasProject } from '@/model/canvas';

test('enabling limits while text is queued prevents provider dispatch',async()=>{
  const spec = findCanvasModel('gemini-3.8-flash')!;
  const text:CanvasJob = {...job,_id:new ObjectId(),status:'queued',chargedUsd:0,modelId:spec.id,inputSnapshot:{prompt:'hello'}};
  const project = {executionBudget:{nodeUsd:1},nodes:[{id:text.nodeId,data:{modelId:spec.id}}]} as unknown as CanvasProject;
  let dispatched = false;
  const result = await dispatchQueuedCanvasJobById(text._id,{
    claimCanvasDispatch:async()=>true,
    findCanvasJobById:async()=>text,findTrustedJobProject:async()=>project,getCatalog:async()=>[spec],
    generateCanvasText:async()=>{dispatched=true;throw new Error('unexpected dispatch');},
    refundCreditUsd:async()=>assert.fail('A zero-cost text job must not touch the wallet'),
    updateCanvasJob:async()=>{},updateCanvasNodeState:async()=>{},claimCanvasJobRefund:async()=>text,getUserCreditUsd:async()=>0,
  });
  assert.equal(dispatched,false);
  assert.match(result?.error ?? '',/預算/);
});

const session = {} as ClientSession;
const job = { canvasId:new ObjectId(), nodeId:'a', flowRunId:'run', chargedUsd:0.1, provider:'google', outputKind:'image' } as CanvasJob;
function ledger(rows: Partial<CanvasJob>[]) {
  return { find(filter: Record<string,unknown>, options: { session: ClientSession }) {
    assert.equal(options.session, session);
    assert.equal(filter.canvasId,job.canvasId);
    assert.deepEqual(filter.refundedAt, {$exists:false});
    assert.equal(filter.clerkUserId,undefined);
    return rows.filter(row=>!row.refundedAt);
  } } as unknown as Collection<CanvasJob>;
}
const jobs = ledger([{chargedUsd:0.2,flowRunId:'run'}, {chargedUsd:1,flowRunId:'old'}, {chargedUsd:7,flowRunId:'run',refundedAt:new Date()}]);

test('budget accepts blank limits, zero and four decimals, rejects malformed amounts and fields',()=>{
  assert.deepEqual(parseCanvasBudget(undefined),{});
  assert.deepEqual(parseCanvasBudget({projectUsd:0,nodeUsd:0.0001}),{projectUsd:0,nodeUsd:0.0001});
  for(const value of [null,-1,NaN,Infinity,0.00001,'2',1e18]) assert.throws(()=>parseCanvasBudget({nodeUsd:value}));
  assert.throws(()=>parseCanvasBudget({other:2}));
});
test('project covers all members, flow resets per run, node limits each execution and refunds release spend',async()=>{
  await checkCanvasBudget({projectUsd:1.3,flowUsd:0.3,nodeUsd:0.1},job,jobs,session);
  for(const cap of [{projectUsd:1.2999},{flowUsd:0.2999},{nodeUsd:0.0999},{nodeUsd:0}]) {
    await assert.rejects(checkCanvasBudget(cap,job,jobs,session),/預算/);
  }
  await checkCanvasBudget({flowUsd:0},{...job,flowRunId:undefined},jobs,session);
});
test('unbounded charges fail closed with limits, fixed free jobs still work',async()=>{
  const text = {...job,chargedUsd:0,outputKind:'text' as const};
  await checkCanvasBudget(undefined,text,jobs,session);
  for(const cap of [{nodeUsd:1},{flowUsd:2},{projectUsd:3}]) await assert.rejects(checkCanvasBudget(cap,text,jobs,session),/預算/);
  await checkCanvasBudget({nodeUsd:0},{...job,chargedUsd:0},jobs,session);
  await assert.rejects(checkCanvasBudget({projectUsd:1},{...job,chargedUsd:NaN},jobs,session),/預算/);
});
test('transaction aborts a claimed node before debit or insert when its budget changed',async()=>{
  const calls:string[]=[];
  await assert.rejects(commitCanvasSubmission(job,async work=>work({findJob:async()=>null,claim:async()=>{calls.push('claim');return true;},
    checkBudget:async()=>checkCanvasBudget({nodeUsd:0},job,jobs,session),debit:async()=>{calls.push('debit');},insert:async()=>{calls.push('insert');}})),/預算/);
  assert.deepEqual(calls,['claim']);
});
