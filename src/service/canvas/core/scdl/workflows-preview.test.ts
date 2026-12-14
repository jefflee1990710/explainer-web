import test from 'node:test';
import assert from 'node:assert/strict';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import type { CanvasAgentGraph } from '@/model/canvas-agent';
import { encodeScdl } from './codec';
import { expandWorkflow } from './workflows';
import { previewWorkflow, workflowCsv } from './workflows-preview';
import { personalKey, personalSnapshot } from './workflows-personal';

const template:CanvasAgentGraph={nodes:[{id:'p',type:'prompt',position:{x:0,y:0},data:{text:'{{a}} {{b:boolean}}',lastJobId:'job'}}],edges:[]};
test('sample and remainder preserve reordered, multiline and quoted values',()=>{
  const csv=workflowCsv(['b','a'],[new Map([['b','false'],['a','"x",\ny']]),new Map([['b','true'],['a','second']])]);
  const plan=previewWorkflow(template,csv,[]);
  assert.equal(plan.batch.copies,2);
  assert.equal(plan.batch.nodes,2);
  const sample=expandWorkflow({nodes:[],edges:[]},template,plan.first,[]);
  assert.equal(sample.nodes[0].data.text,'"x",\ny false');
  const result=expandWorkflow(sample,template,plan.remaining,[]);
  assert.equal(result.nodes[1].data.text,'second true');
  assert.equal(result.nodes.length,2);
});
test('known costs scale per copy, unknown costs stay separate',()=>{
  const modelIds=['mentalok:flux-schnell','missing',STATIC_CANVAS_MODELS.find(m=>m.category==='text')!.id];
  const nodes=modelIds.map((modelId,i)=>({id:`m${i}`,type:'model' as const,position:{x:i,y:0},data:{modelId}}));
  const plan=previewWorkflow({...template,nodes:[...template.nodes,...nodes]},'a,b\nx,true\ny,false',STATIC_CANVAS_MODELS);
  assert.equal(plan.batch.unknown,4);
  assert.ok(plan.sample.usd>0);
  assert.equal(plan.batch.usd,2*plan.sample.usd);
  assert.equal(plan.batch.nodes,8);
});
test('private snapshots preserve variables, omit job state and isolate names by owner',()=>{
  assert.notEqual(personalKey('u','x'),personalKey('v','x'));
  assert.equal(personalKey('u',' x '),personalKey('u','x'));
  assert.throws(()=>personalKey('u','  '));
  assert.throws(()=>personalSnapshot('x'.repeat(250001)));
  const xml=personalSnapshot(encodeScdl(template));
  assert.match(xml,/b:boolean/);
  assert.doesNotMatch(xml,/lastJobId/);
});
