import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId, type Collection } from 'mongodb';
import { recoverCanvasWorkerTasks } from '../worker-recovery';
import type { CanvasProject } from '@/model/canvas';
import type { CanvasJob } from '@/model/canvas';
import { commitCanvasSubmission, type SubmissionTransaction } from './submission';

const job = (): CanvasJob => ({_id:new ObjectId(),canvasId:new ObjectId(),nodeId:'n',clerkUserId:'editor',provider:'google',modelId:'m',providerModelId:'m',status:'queued',inputSnapshot:{},chargedUsd:2,createdAt:new Date(),updatedAt:new Date()});
for (const crash of ['claim','budget','debit','insert',null] as const) test(`submission termination after ${crash ?? 'commit'} retains all or none, retry never debits twice`, async()=>{
 const j=job(); let durable={balance:10,claimed:false,job:null as CanvasJob|null};
 const transact=async<T>(work:(tx:SubmissionTransaction)=>Promise<T>)=>{
   const draft={...durable};
   const boundary=(name:string)=>{if(crash===name) throw new Error('terminated');};
   const result=await work({checkBudget:async()=>boundary('budget'),findJob:async()=>draft.job,claim:async()=>{draft.claimed=true;boundary('claim');return true;},debit:async()=>{draft.balance-=2;boundary('debit');},insert:async(value)=>{draft.job=value;boundary('insert');}});
   durable=draft; return result;
 };
 if(crash) {await assert.rejects(commitCanvasSubmission(j,transact),/terminated/);assert.deepEqual(durable,{balance:10,claimed:false,job:null});}
 else {await commitCanvasSubmission(j,transact);await commitCanvasSubmission(j,transact);assert.equal(durable.balance,8);assert.equal(durable.job?.clerkUserId,'editor');assert.equal(durable.job?.status,'queued');}
});
test('lost commit acknowledgement retries the same persisted identity without a second debit',async()=>{
 const j=job(); let stored:CanvasJob|null=null; let debits=0; let claimed=0;
 const transact=async<T>(work:(tx:SubmissionTransaction)=>Promise<T>)=>work({checkBudget:async()=>{},findJob:async()=>stored,claim:async()=>{claimed++;return true;},debit:async()=>{debits++;},insert:async(value)=>{stored=value;}});
 await assert.rejects((async()=>{await commitCanvasSubmission(j,transact);throw new Error('lost acknowledgement');})());
 assert.equal(await commitCanvasSubmission(j,transact),true);
 assert.equal(debits,1);assert.equal(claimed,1);
 await assert.rejects(commitCanvasSubmission({...j,clerkUserId:'owner'},transact),/identity mismatch/);
 await assert.rejects(commitCanvasSubmission({...j,flowRunId:'another'},transact),/identity mismatch/);
 assert.equal(debits,1);
});

test('committed submission survives process termination before enqueue and is recovered without another debit',async()=>{
 const j=job(); let saved:CanvasJob|null=null; let debits=0;
 await commitCanvasSubmission(j,async(work)=>work({checkBudget:async()=>{},findJob:async()=>saved,claim:async()=>true,debit:async()=>{debits++;},insert:async(value)=>{saved=value;}}));
 const tasks:string[]=[];
 const cursor={sort(){return this;},limit(){return this;},async toArray(){return [saved!];}};
 const count=await recoverCanvasWorkerTasks(10,async(input)=>{tasks.push(String(input.targetId));},{
   jobs:async()=>({find:()=>cursor}) as unknown as Collection<CanvasJob>,
   projects:async()=>({find:()=>({limit:()=>({toArray:async()=>[]})})}) as unknown as Collection<CanvasProject>,
 });
 assert.equal(count,1);assert.deepEqual(tasks,[String(j._id)]);assert.equal(debits,1);
});

test('claim failure never debits or creates a recoverable job',async()=>{
 const result=await commitCanvasSubmission(job(),async(work)=>work({checkBudget:async()=>{},findJob:async()=>null,claim:async()=>false,debit:async()=>assert.fail('debit'),insert:async()=>assert.fail('insert')}));
 assert.equal(result,false);
});
