import test from 'node:test';
import assert from 'node:assert/strict';
import {ObjectId} from 'mongodb';
import {makeProposal,type ProposalMessage} from './proposal';
import {resolveProposal,type proposalDeps} from './resolve-proposal';
import {serializeCanvasAgentMessage} from './history';
import {reconcileGraph} from './reconcile';
import type {CanvasGraphDelta} from '@/model/canvas-agent';

function setup() {
  const canvasId = new ObjectId();
  const user:ProposalMessage = {_id:new ObjectId(),canvasId,clerkUserId:'me',role:'user',language:'en',text:'draft',createdAt:new Date()};
  const base = {nodes:[],edges:[],groups:[]};
  const nodes = ['one','two'].map(id=>({id,type:'prompt' as const,position:{x:0,y:0},data:{label:id,prompt:'private'}}));
  const draft:ProposalMessage = {...user,_id:new ObjectId(),role:'assistant',proposal:{...makeProposal(base,{...base,nodes}),userMessageId:user._id,memory:{voice:'private'},executionRequest:{mode:'run',nodeIds:['one']}}};
  const calls:string[] = [];
  let consumed=false;
  const deps = {
    client:async()=>({withSession:(fn:CallableFunction)=>fn({withTransaction:(callback:CallableFunction)=>callback()})}),
    projects:async()=>({findOne:async(filter:{$or:unknown})=>{
      assert.deepEqual(filter.$or,[{clerkUserId:'me'},{editorUserIds:'me'}]);
      return base;
    }}),
    messages:async()=>({findOne:async(filter:{role:string;clerkUserId:string;canvasId:ObjectId})=>{
      assert.equal(filter.clerkUserId,'me');assert.ok(filter.canvasId.equals(canvasId));
      return filter.role==='user' ? user : consumed ? null : {...draft};
    },replaceOne:async(_filter:unknown,replacement:ProposalMessage)=>{
      assert.equal(replacement.proposal,undefined);consumed=true;calls.push('consume');return {matchedCount:1};
    },updateOne:async()=>({matchedCount:1})}),
    commit:async(_uid:string,_id:string,edit:{delta:CanvasGraphDelta})=>{
      calls.push('commit');return {project:reconcileGraph(base,edit.delta).graph,applied:true,conflicts:0};
    },
    quote:async()=>{calls.push('quote');return {id:'quote'};},
  } as unknown as typeof proposalDeps;
  const decide=(selected:number[]|null)=>resolveProposal('me',canvasId.toHexString(),{messageId:draft._id.toHexString(),selected},deps);
  return {decide,draft,calls,deps};
}

test('pending scope omits raw inputs, memory, applied operations and quotes',()=>{
  const dto=serializeCanvasAgentMessage(setup().draft);
  assert.equal(dto.proposal?.groups.length,2);
  assert.ok(!JSON.stringify(dto).includes('private'));
  assert.equal(dto.ops,undefined);assert.equal(dto.executionQuote,undefined);
});
test('rejected proposals cannot be replayed',async()=>{
  const {decide,calls}=setup();
  assert.ok((await decide(null)).ok);assert.equal((await decide([0])).ok,false);
  assert.deepEqual(calls,['consume']);
});
test('partial approval commits only selected nodes without requesting execution',async()=>{
  const {decide,calls}=setup();
  const result=await decide([1]);assert.ok(result.ok);
  assert.deepEqual(result.graph.nodes.map(n=>n.id),['two']);assert.deepEqual(calls,['commit','consume']);
});
test('full approval obtains a separate quote only after consumption',async()=>{
  const {decide,calls}=setup();
  const result=await decide([0,1]);assert.ok(result.ok);
  assert.equal(result.reply.executionQuote?.id,'quote');assert.deepEqual(calls,['commit','consume','quote']);
});
test('failed postconditions block full approval before consumption and quoting',async()=>{
  const {decide,calls,draft}=setup();
  draft.proposal!.checks=[{nodes:[{nodeId:'missing'}]}];
  assert.equal((await decide([0,1])).ok,false);
  assert.deepEqual(calls,['commit']);
});
test('revocation blocks both decision paths',async()=>{
  const {decide,calls,deps}=setup();
  deps.projects=async()=>({findOne:async()=>null} as unknown as Awaited<ReturnType<typeof deps.projects>>);
  assert.equal((await decide([0])).ok,false);assert.equal((await decide(null)).ok,false);assert.deepEqual(calls,[]);
});
