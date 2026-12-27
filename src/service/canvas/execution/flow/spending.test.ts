import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import type { CanvasProject, CanvasFlowRunState } from '@/model/canvas';
import { STATIC_CANVAS_MODELS } from '../../catalog/model-catalog';
import { quoteFlow, budgetIssue, outstandingUsd } from './spending';

const project = { _id:new ObjectId(),clerkUserId:'payer',edges:[],nodes:[
  ...[1,2,3].flatMap(i=>[
    {id:'t'+i,type:'model',data:{modelId:'google:gemini-3.1-flash-lite',prompt:'Write a prompt'}},
    {id:'v'+i,type:'model',data:{modelId:'higgsfield:kling-video/v4.5-preview',durationSeconds:5,resolution:'1080p'}},
  ]),{id:'s',type:'model',data:{modelId:'ffmpeg:sequence'}},
]} as unknown as CanvasProject;
const run:CanvasFlowRunState={flowRunId:'flow',runnerUserId:'payer',status:'running',currentWave:1,totalWaves:1,startedAt:new Date(),updatedAt:new Date(),activeWaveJobIds:[],waves:[project.nodes.map(n=>n.id)],failedNodeIds:[],waveIndex:0};

test('reject the whole $1 run before charging even the first writer',async()=>{
  const quote=await quoteFlow(project,run,[...STATIC_CANVAS_MODELS]);
  assert.equal(quote.unbounded,false);
  assert.ok(quote.requiredUsd>5.319);
  assert.equal(quote.costs.find(c=>c.nodeId==='v1')?.usd,1.773);
  assert.equal(budgetIssue(quote,{walletUsd:1,spentUsd:0})?.requiredUsd,quote.requiredUsd);
  assert.equal(budgetIssue(quote,{walletUsd:quote.requiredUsd,spentUsd:0}),undefined);
  for(const cap of [{nodeUsd:1},{flowUsd:5},{projectRemainingUsd:5}])assert.ok(budgetIssue(quote,{walletUsd:'unlimited',spentUsd:0,...cap}));
});
test('exclude watched and reusable nodes; retain reruns and text holds until settlement',async()=>{
  const cached={...project,nodes:project.nodes.map(n=>({...n,data:{...n.data,status:'completed' as const,outputUrl:'result'}}))};
  const q=await quoteFlow(cached,{...run,waitForNodeIds:['v2'],rerunNodeIds:['t1','v1','v2']},[...STATIC_CANVAS_MODELS]);
  assert.deepEqual(q.costs.map(c=>c.nodeId).sort(),['t1','v1']);
  assert.equal(outstandingUsd(q.costs,[{nodeId:'t1',status:'running',chargedUsd:0},{nodeId:'v1',status:'queued',chargedUsd:1.773}]),q.costs.find(c=>c.nodeId==='t1')!.usd);
  assert.equal(outstandingUsd(q.costs,[{nodeId:'t1',status:'completed',chargedUsd:.001},{nodeId:'v1',status:'failed',chargedUsd:0}]),0);
});
