import assert from 'node:assert/strict';
import test from 'node:test';
import { graphDelta } from '@/service/canvas-agent/reconcile';
import { savePair, sameInputs } from './save-pair';

const nodes = Array.from({length:300}, (_,i) => ({id:`n${i}`,type:'prompt' as const,position:{x:i,y:1},data:{text:'hello'}}));
const edges = nodes.slice(1).map(({id},i)=>({id,source:nodes[i].id,target:id,sourceHandle:'output',targetHandle:'prompt'}));
const before = {nodes,edges,groups:[]};
const moved = nodes.map((node,i)=>i===0?{...node,position:{x:2,y:0}}:node);

test('movement does not change node inputs but editing does',()=>{
  assert.ok(sameInputs(nodes,moved));
  assert.ok(!sameInputs(nodes,[{...nodes[0],data:{text:'updated'}},...nodes.slice(1)]));
});
test('compact save keeps exactly the same delta including edge order',()=>{
  for(const after of [{...before,nodes:moved},{...before,edges:edges.slice(1)},{...before,edges:edges.slice().reverse()},{...before,edges:[{...edges[0],target:'n5'},...edges.slice(1)]}]){
    assert.deepEqual(graphDelta(...savePair(before,after)),graphDelta(before,after));
  }
  assert.equal(savePair(before,{...before,nodes:moved})[0].nodes.length,1);
});
