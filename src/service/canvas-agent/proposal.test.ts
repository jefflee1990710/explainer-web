import test from 'node:test';
import assert from 'node:assert/strict';
import type { CanvasAgentGraph } from '@/model/canvas-agent';
import { makeProposal, selectProposal } from './proposal';
import { reconcileGraph } from './reconcile';

const node = (id: string) => ({id, type:'prompt' as const, position:{x:0,y:0}, data:{label:id}});
const edge = (source:string,target:string) => ({id:source+target, source, target, sourceHandle:'output',targetHandle:'prompt'});
const base: CanvasAgentGraph = {nodes:['a','b','c','d'].map(node), edges:[edge('a','b'),edge('c','d')],groups:[]};
const after = {nodes:['b','c','d','e','f'].map(node),edges:[edge('e','b'),edge('c','d'),edge('d','f')],groups:[]};

test('replacements stay together and partial approval preserves unrelated links and order', () => {
  const plan = makeProposal(base,after);
  assert.equal(plan.groups.length,2);
  const selected = selectProposal(base,plan,[0]);
  assert.equal(selected.full,false);
  assert.deepEqual(reconcileGraph(base,selected.delta).graph.edges.map(e=>e.id),['eb','cd']);
  assert.deepEqual(reconcileGraph(base,selectProposal(base,plan,[1]).delta).graph.edges.map(e=>e.id),['ab','cd','df']);
  assert.deepEqual(reconcileGraph(base,selectProposal(base,plan,[1,0]).delta).graph,after);
});

test('accepts an unchanged graph after save serialization reorders object keys', () => {
  const plan = makeProposal(base, after);
  const saved: CanvasAgentGraph = {
    ...base,
    nodes: base.nodes.map(n => ({ data: { label: n.data.label }, position: { y: n.position.y, x: n.position.x }, type: n.type, id: n.id })),
    edges: base.edges.map(e => ({ targetHandle: e.targetHandle, sourceHandle: e.sourceHandle, target: e.target, source: e.source, id: e.id })),
  };
  const choice = selectProposal(saved, plan, [0, 1]);
  assert.deepEqual(reconcileGraph(saved, choice.delta).graph, after);
});

test('refuses stale inputs and fabricated or empty selections', () => {
  const plan = makeProposal(base,after);
  for (const ids of [[],[0,0],[3],[-1],[0.5]]) assert.throws(()=>selectProposal(base,plan,ids));
  assert.throws(()=>selectProposal({...base, nodes:[...base.nodes,node('new')]},plan,[0]));
  assert.throws(()=>selectProposal({...base, edges:[...base.edges].reverse()},plan,[0]));
  assert.throws(()=>selectProposal({...base, nodes:base.nodes.map((n,i)=>i===0 ? {...n,data:{...n.data,label:'changed'}} : n)},plan,[0]));
});
