import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ObjectId} from 'mongodb';
import {confirmCanvasAgentExecution,executionConfirmDeps,quoteCanvasAgentExecution,executionFingerprint,executionQuoteDeps} from './execution-confirmation';
import {executionSettings} from './execution-approval';
import type {CanvasProject} from '@/model/canvas';
import {STATIC_CANVAS_MODELS} from '@/service/canvas/catalog/model-catalog';
const project=():CanvasProject=>({_id:new ObjectId(),clerkUserId:'owner',editorUserIds:['editor'],title:'test',viewport:{x:0,y:0,zoom:1},createdAt:new Date(),updatedAt:new Date(),nodes:[{id:'n',type:'model',position:{x:0,y:0},data:{modelId:'openrouter:bytedance-seed/seedream-5-0-pro',prompt:'A mug'}}],edges:[]});
test('quote uses confirmer identity and exact targets; no job is submitted',async()=>{
 const p=project();let previews=0;
 const deps:typeof executionQuoteDeps={readProject:async(user)=>{assert.equal(user,'editor');return p;},getCatalog:async()=>[...STATIC_CANVAS_MODELS],submit:async(input,_deps,preview)=>{assert.equal(input.clerkUserId,'editor');assert.equal(input.nodeId,'n');assert.ok(preview);previews++;preview.prepared(0.135);throw new Error('unreachable');}};
 const quote=await quoteCanvasAgentExecution('editor',p._id.toHexString(),{nodeIds:['n','n'],mode:'run'},deps);
 assert.equal(previews,1);assert.equal(quote.totalUsd,0.135);assert.equal(quote.unknownPrice,false);assert.deepEqual(quote.request.nodeIds,['n']);assert.deepEqual(quote.blockers,[]);
});
test('metered text never reports its zero hold as a free execution',async()=>{
 const p=project();const model={...STATIC_CANVAS_MODELS[0],id:'google:gemini-3.8-flash',category:'text' as const};p.nodes[0].data.modelId=model.id;
 const quote=await quoteCanvasAgentExecution('editor','x',{nodeIds:['n'],mode:'run'},{...executionQuoteDeps,readProject:async()=>p,getCatalog:async()=>[model],submit:async(_i,_d,preview)=>{preview!.prepared(0);throw new Error('unreachable');}});
 assert.equal(quote.nodes[0].costUsd,null);assert.equal(quote.unknownPrice,true);
});

test('date-dependent token prices refresh confirmation even when quantity and hold stay unknown',async(t)=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-31T23:59:59Z').getTime()});
 const p=project();p.nodes[0].data.modelId='google:gemini-3.8-flash';
 const deps:typeof executionQuoteDeps={readProject:async()=>p,getCatalog:async()=>[...STATIC_CANVAS_MODELS],submit:async(_i,_d,preview)=>{preview!.prepared(0);throw new Error('unreachable');}};
 const saved=await quoteCanvasAgentExecution('editor',p._id.toHexString(),{nodeIds:['n'],mode:'run'},deps);
 assert.deepEqual(saved.nodes[0].tokenRates,{inputUsdPerMillion:1.35,outputUsdPerMillion:6.75});
 t.mock.timers.setTime(new Date('2027-01-01T00:00:00Z').getTime());
 const fresh=await quoteCanvasAgentExecution('editor',p._id.toHexString(),saved.request,deps);
 let refreshed=false;
 const result=await confirmCanvasAgentExecution('editor',p._id.toHexString(),new ObjectId().toHexString(),saved.id,{...executionConfirmDeps,
  messages:async()=>({findOne:async()=>({executionQuote:saved}),updateOne:async()=>{refreshed=true;return {modifiedCount:1};}} as unknown as Awaited<ReturnType<typeof executionConfirmDeps.messages>>),
  quote:async()=>fresh,startFlow:async()=>{assert.fail('new rates require another human click');},
 });
 assert.equal(result.ok,false);assert.equal(refreshed,true);assert.equal(saved.totalUsd,fresh.totalUsd);assert.equal(saved.unknownPrice,fresh.unknownPrice);
 assert.deepEqual(fresh.nodes[0].tokenRates,{inputUsdPerMillion:2.7,outputUsdPerMillion:13.5});
});

test('rechecks Director policy against the live graph when preparing a quote',async()=>{
 const p=project();p.nodes[0].data.modelId='scro:explainer';
 const quote=await quoteCanvasAgentExecution('editor','x',{nodeIds:['n'],mode:'run'},{...executionQuoteDeps,readProject:async()=>p,getCatalog:async()=>[...STATIC_CANVAS_MODELS],submit:async()=>assert.fail('must not reach executor')});
 assert.match(quote.blockers.join(' '),/Director/);
});

test('a parallel group invalidates earlier confirmations and blocks new assistant runs', async () => {
 const p = project();
 const before = executionFingerprint(p);
 const flowRunId = 'parallel-12345678-1234-4123-8123-123456789abc';
 p.parallelFlowRuns = { [flowRunId]: { flowRunId, runnerUserId: 'owner', status: 'running', currentWave: 1, totalWaves: 1,
  waveIndex: 0, waves: [['n']], activeWaveJobIds: [], failedNodeIds: [], startedAt: new Date(), updatedAt: new Date() } };
 assert.notEqual(executionFingerprint(p), before);
 const quote = await quoteCanvasAgentExecution('editor', 'x', {nodeIds:['n'],mode:'run'}, {
  readProject:async()=>p,getCatalog:async()=>[...STATIC_CANVAS_MODELS],submit:async(_i,_d,preview)=>preview!.prepared(0.1),
 });
 assert.ok(quote.blockers.some(b => b.includes('flow')));
});

test('missing permission fails before preflight',async()=>{
 await assert.rejects(quoteCanvasAgentExecution('stranger','x',{nodeIds:['n'],mode:'run'},{...executionQuoteDeps,readProject:async()=>null}),/not found/);
});
test('busy and invalid scope never become silently runnable',async()=>{
 const p=project();p.nodes[0].data.status='running';
 const q=await quoteCanvasAgentExecution('editor','x',{nodeIds:['n','missing'],mode:'run'},{...executionQuoteDeps,readProject:async()=>p,getCatalog:async()=>[...STATIC_CANVAS_MODELS],submit:async()=>({ok:false,code:'INVALID_INPUTS',error:'blocked'})});
 assert.ok(q.blockers.some(s=>s.includes('running')));assert.ok(q.blockers.some(s=>s.includes('missing')));
});
test('unresolved dependencies are unknown-priced only when explicitly selected',async()=>{
 const p=project();p.nodes.push({id:'upstream',type:'model',position:{x:0,y:0},data:{modelId:'openrouter:bytedance-seed/seedream-5-0-pro',prompt:'source'}});
 p.edges.push({id:'e',source:'upstream',sourceHandle:'output',target:'n',targetHandle:'refImages'});
 const deps:typeof executionQuoteDeps={...executionQuoteDeps,readProject:async()=>p,getCatalog:async()=>[...STATIC_CANVAS_MODELS],submit:async(input,_d,preview)=>{
  if(input.nodeId==='n')return {ok:false,code:'INVALID_INPUTS',error:'Upstream missing',missingUpstreamNodeIds:['upstream'],missingRequiredFields:['refImages']};
  preview!.prepared(0.1);throw new Error('unreachable');
 }};
 const blocked=await quoteCanvasAgentExecution('editor','x',{nodeIds:['n'],mode:'run'},deps);assert.equal(blocked.blockers.length,1);assert.deepEqual(blocked.request.nodeIds,['n']);
 const scoped=await quoteCanvasAgentExecution('editor','x',{nodeIds:['upstream','n'],mode:'run'},deps);assert.deepEqual(scoped.blockers,[]);assert.equal(scoped.unknownPrice,true);assert.equal(scoped.totalUsd,0.1);assert.equal(scoped.nodes[1].costUsd,null);
});

test('completed run reuses output whereas rerun estimates charge',async()=>{
 const p=project();p.nodes[0].data.status='completed';p.nodes[0].data.outputUrl='https://example.com/image.png';
 let count=0;const deps:typeof executionQuoteDeps={...executionQuoteDeps,readProject:async()=>p,getCatalog:async()=>[...STATIC_CANVAS_MODELS],submit:async(_i,_d,preview)=>{count++;preview!.prepared(0.2);throw new Error('unreachable');}};
 const reuse=await quoteCanvasAgentExecution('editor','x',{nodeIds:['n'],mode:'run'},deps);assert.equal(reuse.nodes[0].willRun,false);assert.equal(count,0);
 const rerun=await quoteCanvasAgentExecution('editor','x',{nodeIds:['n'],mode:'rerun'},deps);assert.equal(rerun.totalUsd,0.2);assert.equal(count,1);
});
test('duplicate confirmation and stale quotes cannot start a flow',async()=>{
 const p=project();const messageId=new ObjectId().toHexString();
 const saved={id:'quote',request:{nodeIds:['n'],mode:'run' as const},expiresAt:new Date(Date.now()+60000).toISOString(),fingerprint:executionFingerprint(p),nodes:[{id:'n',label:'n',costUsd:0.1,willRun:true}],totalUsd:0.1,unknownPrice:false,blockers:[]};
 let confirmed=true;let starts=0;let changed=false;let replacements=0;
 const deps:typeof executionConfirmDeps={...executionConfirmDeps,
  messages:async()=>({findOne:async()=>({executionQuote:saved,...(confirmed?{executionConfirmedAt:new Date()}: {})}),updateOne:async()=>{replacements++;return {modifiedCount:1};}} as unknown as Awaited<ReturnType<typeof executionConfirmDeps.messages>>),
  quote:async()=>({...saved,id:'fresh',totalUsd:changed?0.2:0.1}),
  startFlow:async()=>{starts++;throw new Error('must not start');},
 };
 assert.equal((await confirmCanvasAgentExecution('editor',p._id.toHexString(),messageId,'quote',deps)).ok,false);
 assert.equal(starts,0);confirmed=false;changed=true;
 const result=await confirmCanvasAgentExecution('editor',p._id.toHexString(),messageId,'quote',deps);
 assert.equal(result.ok,false);assert.equal(replacements,1);assert.equal(starts,0);
});

test('expired confirmation refreshes quote and requires another human click',async()=>{
 const p=project();const messageId=new ObjectId().toHexString();const saved={id:'old',request:{nodeIds:['n'],mode:'run' as const},expiresAt:new Date(0).toISOString(),fingerprint:executionFingerprint(p),nodes:[{id:'n',label:'n',costUsd:0.1,willRun:true}],totalUsd:0.1,unknownPrice:false,blockers:[]};
 let updates=0;
 const deps:typeof executionConfirmDeps={...executionConfirmDeps,messages:async()=>({findOne:async()=>({executionQuote:saved}),updateOne:async()=>{updates++;return {modifiedCount:1};}} as unknown as Awaited<ReturnType<typeof executionConfirmDeps.messages>>),quote:async()=>({...saved,id:'new',expiresAt:new Date(Date.now()+60000).toISOString()}),startFlow:async()=>{assert.fail('expired quote must not execute');}};
 const result=await confirmCanvasAgentExecution('editor',p._id.toHexString(),messageId,'old',deps);
 assert.equal(result.ok,false);assert.equal(updates,1);if(!result.ok && 'quote' in result)assert.equal(result.quote?.id,'new');
});

test('successful confirmation installs one exact flow with the editor as payer',async()=>{
 const p=project();const messageId=new ObjectId().toHexString();let consumed=false;let installed=0;
 const saved={id:'quote',request:{nodeIds:['n'],mode:'rerun' as const},expiresAt:new Date(Date.now()+60000).toISOString(),fingerprint:executionFingerprint(p),nodes:[{id:'n',label:'n',costUsd:0.1,willRun:true}],totalUsd:0.1,unknownPrice:false,blockers:[]};
 const deps:typeof executionConfirmDeps={...executionConfirmDeps,
  messages:async()=>({findOne:async()=>({executionQuote:saved,...(consumed?{executionConfirmedAt:new Date()}: {})}),updateOne:async()=>{if(consumed)return {modifiedCount:0};consumed=true;return {modifiedCount:1};}} as unknown as Awaited<ReturnType<typeof executionConfirmDeps.messages>>),
  projects:async()=>({updateOne:async(_filter:unknown,update:{ $set:{activeFlowRun:{runnerUserId:string;waves:string[][]}}})=>{installed++;assert.equal(update.$set.activeFlowRun.runnerUserId,'editor');assert.deepEqual(update.$set.activeFlowRun.waves,[['n']]);return {modifiedCount:1};}} as unknown as Awaited<ReturnType<typeof executionConfirmDeps.projects>>),
  client:async()=>({withSession:async(work:(session:unknown)=>unknown)=>work({withTransaction:async(work:()=>unknown)=>work()})} as unknown as Awaited<ReturnType<typeof executionConfirmDeps.client>>),
  admitFlow:async(_project,_run,install)=>install({} as import('mongodb').ClientSession),
  readProject:async()=>p,quote:async()=>({...saved,id:'fresh'}),
  startFlow:async(params,overrides)=>{assert.equal(params.clerkUserId,'editor');assert.deepEqual(params.nodeIds,['n']);const run={flowRunId:'flow',runnerUserId:params.clerkUserId,status:'running' as const,currentWave:1,totalWaves:1,waveIndex:0,waves:[['n']],activeWaveJobIds:[],failedNodeIds:[],startedAt:new Date(),updatedAt:new Date()};const ok=await overrides!.setActiveFlowRun!(p._id,params.clerkUserId,run);return ok?{ok:true,activeFlowRun:run}:{ok:false,error:'duplicate'};},
 };
 assert.equal((await confirmCanvasAgentExecution('editor',p._id.toHexString(),messageId,'quote',deps)).ok,true);
 assert.equal((await confirmCanvasAgentExecution('editor',p._id.toHexString(),messageId,'quote',deps)).ok,false);
 assert.equal(installed,1);
});

test('changing video prompt mode invalidates the quote and approved settings', () => {
  const p = project();
  p.nodes[0].data.videoPromptMode = 'raw';
  const quote = executionFingerprint(p);
  const settings = executionSettings(p.nodes, p.edges, ['n']);
  p.nodes[0].data.videoPromptMode = 'director';
  assert.notEqual(executionFingerprint(p), quote);
  assert.notEqual(executionSettings(p.nodes, p.edges, ['n']), settings);
});

test('fingerprint invalidates edits; execution settings tolerate generated outputs only',()=>{
 const p=project();const fingerprint=executionFingerprint(p);const settings=executionSettings(p.nodes,p.edges,['n']);
 p.nodes[0].position.x=10;assert.equal(executionFingerprint(p),fingerprint);
 p.nodes[0].data.text='Manual model text';assert.notEqual(executionSettings(p.nodes,p.edges,['n']),settings);delete p.nodes[0].data.text;
 p.nodes.push({id:'prompt',type:'prompt',position:{x:0,y:0},data:{text:'Original input'}});
 const inputSettings=executionSettings(p.nodes,p.edges,['n']);p.nodes[1].data.text='Edited input';assert.notEqual(executionSettings(p.nodes,p.edges,['n']),inputSettings);p.nodes.pop();
 p.nodes[0].data.outputUrl='https://example.com/a.png';p.nodes[0].data.status='completed';assert.notEqual(executionFingerprint(p),fingerprint);assert.notEqual(executionSettings(p.nodes,p.edges,['n']),settings);
 p.nodes.push({id:'external',type:'model',position:{x:0,y:0},data:{outputUrl:'before'}});
 const withExternal=executionSettings(p.nodes,p.edges,['n']);p.nodes[1].data.outputUrl='after';assert.notEqual(executionSettings(p.nodes,p.edges,['n']),withExternal);
 p.nodes.pop();p.nodes[0].data.prompt='Changed';assert.notEqual(executionSettings(p.nodes,p.edges,['n']),settings);
});
