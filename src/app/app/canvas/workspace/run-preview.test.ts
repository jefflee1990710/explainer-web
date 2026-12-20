import test from 'node:test';
import assert from 'node:assert/strict';
import { runPreview } from './run-preview';
import { TEXT_STATIC_MODELS } from '@/service/canvas/catalog/text-models';
import type { CanvasNode } from '@/model/canvas';

const nodes: CanvasNode[]=['a','b','c'].map(id=>({id,type:'model',position:{x:0,y:0},data:{modelId:TEXT_STATIC_MODELS[0].id,status:'completed',outputUrl:id}}));
test('reuse excludes old outputs and affected consumers, uncapped tokens are separate',()=>{
  const changed = nodes.map(n=>n.id==='a'?{...n,data:{...n.data,staleOutputUrl:'a'}}:n);
  const edges=[{id:'ab',source:'a',target:'b',sourceHandle:'output',targetHandle:'prompt'}];
  const plan=runPreview(changed,edges,TEXT_STATIC_MODELS,'reuse');
  assert.deepEqual(plan.ids,['a','b']);
  assert.equal(plan.variable,2);
  assert.equal(plan.reused,1);
  assert.equal(runPreview(nodes,edges,TEXT_STATIC_MODELS,'all').ids.length,3);
  assert.equal(runPreview(nodes,edges,TEXT_STATIC_MODELS,'reuse').ids.length,0);
});

test('scoped rerun prices only confirmed nodes, never silently drops a locked or busy input',()=>{
  const ids=['a','b'];
  const plan=runPreview(nodes,[],TEXT_STATIC_MODELS,'all',new Set(),ids);
  assert.deepEqual(plan.ids,ids);
  assert.equal(plan.variable,2);
  assert.throws(()=>runPreview(nodes,[],TEXT_STATIC_MODELS,'all',new Set(['a']),ids));
  assert.throws(()=>runPreview(nodes.slice(1),[],TEXT_STATIC_MODELS,'all',new Set(),ids));
  assert.throws(()=>runPreview([{...nodes[0],data:{status:'running'}},...nodes.slice(1)],[],TEXT_STATIC_MODELS,'all',new Set(),ids));
});

test('scoped style transfer never quotes the placeholder tool price',()=>{
  const tool={...TEXT_STATIC_MODELS[0],id:'scro:style-transfer',category:'image' as const};
  const plan=runPreview([{...nodes[0],data:{modelId:tool.id}}],[],[tool],'all',new Set(),['a']);
  assert.equal(plan.variable,1);
  assert.equal(plan.estimate,0);
});

test('retry excludes idle siblings and completed branches',()=>{
  const graph = nodes.map(({id,...node})=>({...node,id,data:{...node.data,status:id==='b'?'failed' as const:'idle' as const}}));
  assert.deepEqual(runPreview(graph,[],TEXT_STATIC_MODELS,'failed').ids,['b']);
});

test('draft skips video descendants and respects locked branches',()=>{
  const text = TEXT_STATIC_MODELS[0];
  const video = {...text,id:'video',output:{...text.output,type:'video' as const}};
  const graph = nodes.map(node=>({...node,data:{modelId:node.id==='a'?'video':text.id}}));
  const edges=[{id:'ab',source:'a',target:'b',sourceHandle:'output',targetHandle:'video'}];
  assert.deepEqual(runPreview(graph,edges,[text,video],'draft').ids,['c']);
  assert.deepEqual(runPreview(graph,edges,[text,video],'all',new Set(['a'])).ids,['c']);
});
