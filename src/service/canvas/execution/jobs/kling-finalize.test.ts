import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import type { CanvasJob, CanvasProject } from '@/model/canvas';
import { HIGGSFIELD_STATIC_MODELS } from '../../catalog/higgsfield-models';
import { submitCanvasNodeJob } from './submit';
import { dispatchQueuedCanvasJobById } from './dispatch';
import type { CanvasExecutorDeps } from './deps';
import { CanvasBudgetError } from './budget';
import { pollSingleCanvasJobById } from './poll';
import { serializeCanvasJob } from '@/presentation/serialize/canvas';

test('draft pins the five second default and polling exposes only its internal receipt', async () => {
  const {project,input,deps,draft,saved}=fixture();
  project.nodes[0].data = { modelId:draft.modelId, resolution:'480p', prompt:'boat', toolParams:{durationPreset:'45s',draft_id:'fake'} };
  assert.ok((await submitCanvasNodeJob({...input,finalizeDraft:undefined},deps)).ok);
  const [job]=saved;
  assert.equal(job.chargedUsd,0.441);
  assert.equal(job.inputSnapshot.durationSeconds,5);
  assert.equal(job.inputSnapshot.finalizeDraftId,undefined);
  const result=await pollSingleCanvasJobById(job._id,{...deps,
    findCanvasJobById:async()=>({...job,status:'running',externalJobId:draft.externalJobId}),
    fetchHiggsfieldCanvasVideo:async()=>({request_id:draft.externalJobId!,status:'completed',video:{url:'https://cdn.example/video.mp4'}}),
    persistMedia:async()=>draft.outputUrl!,updateCanvasJob:async()=>{},updateCanvasNodeState:async()=>{},
  });
  assert.ok(result);
  const dto=serializeCanvasJob(result);
  assert.equal(dto.externalJobId,undefined);
  assert.deepEqual(dto.klingDraft,{jobId:String(job._id),seconds:5});
});

test('finalization respects the budget and a rejected draft refunds only the new debit',async()=>{
  const {input,deps,saved}=fixture();
  const denied=await submitCanvasNodeJob(input,{...deps,persistCanvasSubmission:async()=>{throw new CanvasBudgetError('over budget');}});
  assert.ok(!denied.ok && denied.error==='over budget');
  assert.equal(saved.length,0);
  const refunds:number[]=[];
  const result=await submitCanvasNodeJob({...input,deferWorker:false},{...deps,
    submitHiggsfieldCanvasVideo:async()=>({request_id:'failed',status:'failed',error:'expired'}),
    updateCanvasJob:async()=>{},updateCanvasNodeState:async()=>{},claimCanvasJobRefund:async()=>saved[0],
    refundCreditUsd:async(_,amount)=>{refunds.push(amount);},
  });
  assert.ok(!result.ok && result.error==='expired');
  assert.deepEqual(refunds,[1.773]);
});

function fixture() {
  const spec = HIGGSFIELD_STATIC_MODELS[0];
  const draft: CanvasJob = { _id: new ObjectId(), clerkUserId: 'owner', canvasId: new ObjectId(), nodeId: 'clip',
    modelId: spec.id, provider: 'higgsfield', providerModelId: spec.providerModelId, status: 'completed',
    externalJobId: 'b4ccfb38-71fa-409c-9b74-59b10acf5997', outputUrl: 'https://cdn.example/draft.mp4', outputKind: 'video',
    inputSnapshot: {resolution:'480p', durationSeconds:5, prompt:'original', presetId:'16:9'}, chargedUsd:0.441, createdAt:new Date(),updatedAt:new Date() };
  const project = { _id:draft.canvasId, clerkUserId:'owner', title:'Draft', viewport:{x:0,y:0,zoom:1},
    createdAt:new Date(), updatedAt:new Date(), edges:[], nodes:[{id:'clip', type:'model',position:{x:0,y:0},
    data:{modelId:spec.id, durationSeconds:45, lastJobId:String(draft._id), outputUrl:draft.outputUrl, status:'completed',toolParams:{draft_id:'fake'}}}] } as CanvasProject;
  const input = {canvasId:String(project._id),clerkUserId:'owner',nodeId:'clip',deferWorker:true,
    finalizeDraft:{jobId:String(draft._id),confirmedUsd:1.773}};
  const saved: CanvasJob[] = [];
  const deps: Partial<CanvasExecutorDeps> = { findCanvasProject:async()=>project,findTrustedJobProject:async()=>project,
    findCanvasJobsByIds:async()=>[draft],getCatalog:async()=>HIGGSFIELD_STATIC_MODELS,hasHiggsfieldKey:()=>true,
    claimCanvasDispatch: async id => saved.some(job => job._id.equals(id)),
    persistCanvasSubmission:async job=>{saved.push(job);return true;},getUserCreditUsd:async()=>10,findCompletedJobOutputs:async()=>[] };
  return {draft,project,input,deps,saved};
}

test('finalize bills the immutable draft and dispatches only its server request ID',async()=>{
  const {draft,input,deps,saved}=fixture();
  assert.equal((await submitCanvasNodeJob(input,deps)).ok,true);
  const [job]=saved;
  assert.equal(job.chargedUsd,1.773);
  assert.equal(job.inputSnapshot.durationSeconds,5);
  assert.equal(job.inputSnapshot.resolution,'1080p');
  assert.equal(job.inputSnapshot.prompt,'original');
  let sent;
  await dispatchQueuedCanvasJobById(job._id,{...deps,findCanvasJobById:async()=>job,
    claimCanvasDispatch:async()=>true,
    submitHiggsfieldCanvasVideo:async request=>{sent=request;return {request_id:'final',status:'queued'};},
    updateCanvasJob:async()=>{},updateCanvasNodeState:async()=>{},
  });
  assert.deepEqual(sent,{model:draft.providerModelId,finalizeDraftId:draft.externalJobId});
});

test('wrong actor, canvas, node, provider, model, job, status, duration, output or price cannot debit',async()=>{
  for(const patch of [{clerkUserId:'other'},{canvasId:new ObjectId()},{nodeId:'other'},{provider:'argolink'},
    {modelId:'other'},{providerModelId:'other'},{_id:new ObjectId()},{status:'running'},{externalJobId:'bad'},
    {outputUrl:'different'},{refundedAt:new Date()},{inputSnapshot:{resolution:'1080p',durationSeconds:5}},
    ...[undefined,2,46,5.1].map(durationSeconds=>({inputSnapshot:{durationSeconds,resolution:'480p'}}))]){
    const {draft,input,deps,saved}=fixture();
    Object.assign(draft,patch);
    assert.equal((await submitCanvasNodeJob(input,deps)).ok,false,JSON.stringify(patch));
    assert.equal(saved.length,0);
  }
  const {input,deps,saved}=fixture();
  input.finalizeDraft.confirmedUsd=0.441;
  assert.equal((await submitCanvasNodeJob(input,deps)).ok,false);
  assert.equal(saved.length,0);
});
