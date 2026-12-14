import assert from 'node:assert/strict';
import test from 'node:test';
import { graphDelta } from './reconcile';
import { matchesCommittedEdit } from './commit-check';

const old = {id:'clip',type:'model' as const,position:{x:0,y:0},data:{prompt:'old'}};
const base = {nodes:[old],edges:[],groups:[]};
const next = {...base,nodes:[{...old,data:{prompt:'new'}}]};

test('postflight catches discarded prompt changes but ignores concurrent unrelated positions',()=>{
  const delta = graphDelta(base,next);
  assert.equal(matchesCommittedEdit(base,delta),false);
  assert.equal(matchesCommittedEdit({...next,nodes:[{...next.nodes[0],position:{x:99,y:1}}]},delta),true);
});

test('server-owned runtime fields can be absent on new shared nodes',()=>{
  const intended = {...base,nodes:[{...old,data:{...old.data,status:'idle' as const}}]};
  assert.equal(matchesCommittedEdit(base,graphDelta({...base,nodes:[]},intended)),true);
});

test('postflight detects an ignored field removal',()=>{
  const cleared = {...base,nodes:[{...old,data:{}}]};
  assert.equal(matchesCommittedEdit(base,graphDelta(base,cleared)),false);
});

test('postflight catches a restored Director and missing wires even with zero reported conflicts',()=>{
  const director = {...old,id:'director',data:{modelId:'scro:explainer'}};
  const wire = {id:'edge',source:'source',target:'clip',sourceHandle:'output',targetHandle:'prompt'};
  const after = {...next,nodes:[...next.nodes,{...old,id:'source'}],edges:[wire]};
  const delta = graphDelta({...base,nodes:[old,director]},after);
  assert.equal(matchesCommittedEdit({...after,nodes:[...after.nodes,director]},delta),false);
  assert.equal(matchesCommittedEdit({...after,edges:[]},delta),false);
  assert.equal(matchesCommittedEdit(after,delta),true);
});
