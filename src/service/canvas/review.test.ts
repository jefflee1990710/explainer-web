import test from 'node:test';
import assert from 'node:assert/strict';
import { applyReview, publicReview, reviewTarget, changeOutputLock, assertLockedOutputs, clientFeedback } from './review';

const feedback = {nickname:' Jo ',text:' Trim ',seconds:0};
const link = {kind:'video' as const,url:'https://example.public.blob.vercel-storage.com/video.mp4',expires:100000,version:3,nodeId:'clip',duration:5,allowComments:true};
test('client feedback binds to the link, is private, and preserves approval and publication',()=>{
  assert.throws(()=>applyReview(state,owner,{type:'publish'},[node]));
  const approved = {...state,status:'approved' as const};
  assert.throws(()=>applyReview(approved,actor,{type:'publish'},[node]));
  assert.deepEqual(publicReview({...approved,link},10),{version:3,status:'approved',published:false,allowComments:true,kind:'video',url});
  const published = applyReview(approved,owner,{type:'publish'},[node]);
  const result = clientFeedback(published,link,feedback,10);
  assert.equal(result.review.revision,2);
  assert.deepEqual(result.review.events[1],{type:'comment',client:true,name:'Jo',text:'Trim',nodeId:'clip',seconds:0,at:new Date(10).toISOString()});
  assert.deepEqual(publicReview({...result.review,link},10),{version:3,status:'approved',published:true,allowComments:true,kind:'video',url});
});
test('expired, disabled, misbound, malformed and over-quota feedback fails closed',()=>{
  for(const patch of [{allowComments:undefined},{allowComments:false},{version:2},{expires:10},{kind:'image' as const}])
    assert.throws(()=>clientFeedback(state,{...link,...patch},feedback,10));
  for(const patch of [{nickname:' '},{nickname:'a'.repeat(41)},{nickname:'a\nb'},{text:' '},{text:'x'.repeat(1501)},{seconds:-1},{seconds:6},{seconds:Infinity},{seconds:'0'},{nodeId:'b'},{version:1},{type:'approved'}])
    assert.throws(()=>clientFeedback(state,link,{...feedback,...patch},10));
  const recent = [1,2,3,4,5];
  assert.throws(()=>clientFeedback(state,{...link,recent},feedback,60000),/Rate/);
  assert.deepEqual(clientFeedback(state,{...link,recent},feedback,60001).recent,[2,3,4,5,60001]);
  assert.equal(clientFeedback(state,{...link,kind:'image'},{nickname:'Jo',text:'OK'},10).review.version,3);
});

import type { CanvasProject } from '@/model/canvas';
import type { ClientSession } from 'mongodb';
import { recordCanvasRevision } from '@/dao/canvas-revisions';

const live = {id:'clip',type:'model' as const,position:{x:0,y:0},data:{outputKind:'video' as const,outputUrl:'https://example.public.blob.vercel-storage.com/video.mp4'}};

test('history boundary rejects deletion before writing any revision for all graph sources',async()=>{
  const before = {nodes:[live],outputLocks:[{nodeId:'clip',version:3}]} as CanvasProject;
  const session = {inTransaction:()=>true} as ClientSession;
  for (const source of ['manual','assistant','restore','generation','collaboration'] as const) {
    await assert.rejects(recordCanvasRevision(before,{...before,nodes:[]},'user',source,session),/已鎖定/);
  }
});

test('only owners lock matching approved, idle outputs and unlock without revoking approval',()=>{
  const approved = applyReview(applyReview(state,actor,{type:'pending'},[node]),owner,{type:'approved'},[node]);
  const project = {nodes:[live],outputLocks:[]};
  const lock = {type:'lock' as const,nodeId:'clip'};
  assert.throws(()=>changeOutputLock(project,state,owner,lock,node));
  assert.throws(()=>changeOutputLock(project,approved,actor,lock,node));
  for (const patch of [{status:'running' as const},{status:'queued' as const},{outputUrl:'other'}]) {
    assert.throws(()=>changeOutputLock({...project,nodes:[{...live,data:{...live.data,...patch}}]},approved,owner,lock,node));
  }
  const result = changeOutputLock(project,approved,owner,lock,node);
  assert.deepEqual(result.outputLocks,[{nodeId:'clip',version:3}]);
  const locked = {...project,outputLocks:result.outputLocks};
  const unlock = {type:'unlock' as const,nodeId:'clip'};
  assert.throws(()=>changeOutputLock(locked,result.review,actor,unlock));
  assert.throws(()=>changeOutputLock(locked,{...result.review,version:4},owner,unlock));
  const next = changeOutputLock(locked,result.review,owner,unlock);
  assert.deepEqual(next.outputLocks,[]);
  assert.equal(next.review.status,'approved');
  assert.deepEqual(next.review.events.map(e=>e.type),['pending','approved','lock','unlock']);
  assert.equal(next.review.revision,4);
  assert.throws(()=>applyReview(approved,owner,unlock,[node]));
});

test('lock guards output identity, allowing layout, prompts and unrelated changes',()=>{
  const before = {nodes:[live],outputLocks:[{nodeId:'clip',version:3}]};
  assert.doesNotThrow(()=>assertLockedOutputs(before,[{...live,position:{x:4,y:1},data:{...live.data,prompt:'edit'}},{...live,id:'other'}]));
  for (const nodes of [[],[live,live],[{...live,data:{}}],[{...live,data:{...live.data,outputUrl:'new'}}],[{...live,data:{...live.data,outputKind:'image' as const}}]])
    assert.throws(()=>assertLockedOutputs(before,nodes),/已鎖定/);
  assert.doesNotThrow(()=>assertLockedOutputs({...before,outputLocks:[]},[]));
});
import type { ReviewState } from '@/model/canvas-review';

const url = 'https://example.public.blob.vercel-storage.com/video.mp4';
const node = { id:'clip', type:'model', x:0,y:0,label:'private',detail:'secret',data:{outputKind:'video' as const,outputUrl:url,prompt:'secret',outputMeta:{url,durationSec:5}} };
const state: ReviewState = {version:3,revision:0,status:'draft',events:[]};
const actor = {role:'editor' as const,name:'Editor'};
const owner = {role:'owner' as const,name:'Owner'};
const action = {type:'comment' as const,text:'  fix ',nodeId:'clip',seconds:0};

test('comments preserve zero, trim and validate node/time on the selected version',()=>{
  const next=applyReview(state,actor,action,[node]);
  assert.ok(next.events[0].type==='comment');
  assert.equal(next.events[0].seconds,0);
  assert.equal(next.events[0].text,'fix');
  assert.equal(next.revision,1);
  for(const change of [{nodeId:'other'},{seconds:-1},{seconds:6},{seconds:Infinity},{text:'  '},{seconds:'1'}])
    assert.throws(()=>applyReview(state,actor,{...action,...change},[node]));
  assert.throws(()=>applyReview(state,actor,action,[{...node,type:'prompt',data:{}}]));
});

test('only owners decide a submitted version and changes can be resubmitted',()=>{
  assert.throws(()=>applyReview(state,owner,{type:'approved'},[node]));
  const pending=applyReview(state,actor,{type:'pending'},[node]);
  assert.throws(()=>applyReview(pending,actor,{type:'approved'},[node]));
  const changes=applyReview(pending,owner,{type:'changes'},[node]);
  const approved=applyReview(applyReview(changes,actor,{type:'pending'},[node]),owner,{type:'approved'},[node]);
  assert.equal(approved.status,'approved');
  assert.equal(approved.version,3);
  assert.equal(approved.events.length,4);
});

test('public link only exposes selected blob and version status until expiry',()=>{
  const target=reviewTarget(node);
  const record={...state,events:applyReview(state,actor,action,[node]).events,link:{...target!,expires:100,hash:'secret',owner:'private'}};
  assert.deepEqual(publicReview(record,99),{version:3,status:'draft',kind:'video',url});
  assert.equal(publicReview(record,100),null);
  assert.equal(publicReview(state,1),null);
  for(const outputUrl of ['https://example.com/a',url+'?token=secret',url+'#secret','javascript:bad'])
    assert.equal(reviewTarget({...node,data:{...node.data,outputUrl}}),null);
  assert.equal(reviewTarget({...node,type:'media'}),null);
});
