import test from 'node:test';
import assert from 'node:assert/strict';
import type { CanvasAgentGraph } from '@/model/canvas-agent';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { captureWorkflow, expandWorkflow, portableWorkflow, workflowVariables, importWorkflow } from './workflows';

const graph: CanvasAgentGraph = {
  nodes: [
    {id:'private-id',type:'prompt',position:{x:10,y:20},data:{text:'private {{brand:string}} {{cost:number}} {{on:boolean}}',label:'private',lastJobId:'private',toolParams:{key:'private'}}},
    {id:'outside',type:'media',position:{x:100,y:0},data:{mediaKind:'image',mediaUrl:'https://private/image'}}
  ], edges: [], groups:[{id:'private-group',memberIds:['private-id'],title:'private',kind:'custom',color:'sky',params:{characterId:'private'}}]
};
test('group capture and quoted CSV append isolated copies without touching original',()=>{
  const workflow=captureWorkflow(graph,'private-group');
  assert.deepEqual(workflowVariables(workflow),['brand','cost','on']);
  const expanded=expandWorkflow(graph,workflow,'\ufeffon,brand,cost\r\ntrue,"A, ""B""\nC",2.50\r\nfalse,D,0\r\n',[]);
  assert.equal(expanded.nodes.length,4);
  assert.equal(expanded.nodes[2].data.text,'private A, "B"\nC 2.5 true');
  assert.equal(expanded.nodes[3].data.text,'private D 0 false');
  assert.equal(expanded.nodes[3].data.lastJobId,undefined);
  assert.equal(new Set(expanded.nodes.map(n=>n.id)).size,4);
  assert.deepEqual(expanded.groups?.[2].memberIds,[expanded.nodes[3].id]);
  assert.ok(expanded.nodes[3].position.y>expanded.nodes[2].position.y);
  assert.equal(graph.nodes.length,2);
});
test('bad row, ambiguous headers, open quotes and conflicting types fail atomically',()=>{
  const workflow=captureWorkflow(graph);
  for(const csv of ['brand,on,cost\na,true,2\nb,false,NaN','brand,on,cost\na,yes,2','brand,on,cost\na,true','brand,brand,cost\na,true,3','brand,on,cost\n"a,true,3']) assert.throws(()=>expandWorkflow(graph,workflow,csv,[]));
  assert.throws(()=>workflowVariables({...workflow,nodes:[{...workflow.nodes[0],data:{text:'{{x:number}}{{x:boolean}}'}}]}));
  assert.equal(graph.nodes.length,2);
});
test('portable wired models reconnect only to the corresponding row',()=>{
  const safe=portableWorkflow({nodes:[graph.nodes[0],{id:'model',type:'model',position:{x:1,y:2},data:{modelId:'mentalok:flux-schnell',seed:1234}}],edges:[{id:'wire',source:'private-id',sourceHandle:'output',target:'model',targetHandle:'prompt'}]});
  const result=expandWorkflow({nodes:[],edges:[]},importWorkflow(JSON.stringify(safe)),'input1\na\nb',STATIC_CANVAS_MODELS);
  assert.equal(result.edges[1].source,result.nodes[2].id);
  assert.equal(result.edges[1].target,result.nodes[3].id);
  assert.equal(result.nodes[3].data.seed,undefined);
});
test('portable files contain only anonymous structure and new input slots, never private values',()=>{
  const safe=portableWorkflow(graph);
  const file=JSON.stringify(safe);
  assert.doesNotMatch(file,/private|brand|cost|outside|https|toolParams/);
  assert.deepEqual(importWorkflow(file),safe);
  assert.deepEqual(workflowVariables(safe),['input1']);
  assert.throws(()=>importWorkflow(JSON.stringify(graph)));
  assert.throws(()=>importWorkflow(file.replace('input1','private')));
  assert.throws(()=>portableWorkflow({...graph,edges:[{id:'private',source:'private-id',sourceHandle:'private',target:'outside',targetHandle:'private'}]}));
});
