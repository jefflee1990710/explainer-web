import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkingGraph } from './working-graph';
import { buildChangeReviewTools, verificationFailures, type ChangeReviewContext } from './change-review';

function setup(review=false) {
  const position = {x:5,y:6};
  const current = {nodes:[
    {id:'p',type:'prompt' as const,position,data:{text:'new',label:'new label'}},
    {id:'s',type:'model' as const,position,data:{modelId:'ffmpeg:sequence'}},
  ],edges:[{id:'e',source:'p',sourceHandle:'output',target:'s',targetHandle:'custom'}]};
  const previous = structuredClone(current);
  previous.nodes[0].data = {text:'old',label:'old label'};
  const graph = createWorkingGraph({...current,catalog:[],assets:[]});
  const changeReview:ChangeReviewContext = {currentVersion:2,checks:[],read:async version => {
    assert.equal(version,1); return {previous,current};
  }};
  const tools = buildChangeReviewTools(graph,{review,changeReview});
  const options = {toolCallId:'id',messages:[],context:{}};
  const history = (restorePaths?:string[]) => {
    const args = {version:1,restorePaths};
    return tools.canvas_history_diff.execute!(args,options);
  };
  return {graph,changeReview,history,verify:tools.verify_canvas_changes.execute!,options};
}

test('explicit checks are reevaluated against the actual returned graph',async()=>{
  const {graph,changeReview,verify,options} = setup();
  const result = await verify({nodes:[{nodeId:'p',type:'prompt'},{nodeId:'gone',exists:false}],prompts:[{nodeId:'p',equals:'new'}],
    wires:[{sourceId:'p',targetId:'s',targetPort:'custom'}],timelines:[{nodeId:'s',clips:0}]},options);
  assert.deepEqual(result,{ok:true,scope:'draft',failures:[]});
  graph.nodes[0].data.text='different';
  graph.edges=[];
  graph.nodes.pop();
  assert.deepEqual(verificationFailures(graph,changeReview.checks),['prompt p','wire p -> s:custom','sequence s']);
  assert.deepEqual(await verify({},options),{ok:false,error:'Provide explicit assertions.'});
});

test('Video review only compares revisions even when called directly',async()=>{
  const {graph,history} = setup(true);
  assert.match(JSON.stringify(await history()),/nodes.p.data.text/);
  assert.match(JSON.stringify(await history(['nodes.p.data.text'])),/unavailable/);
  assert.deepEqual(graph.ops,[]);
});

test('unsupported selections fail atomically and valid selections emit ordinary graph operations',async()=>{
  const {graph,history} = setup();
  await history(['nodes.p.data.text','nodes.p.data.label']);
  assert.deepEqual(graph.ops,[]);
  assert.equal(graph.nodes[0].data.text,'new');
  await history(['nodes.p.data.text']);
  assert.deepEqual(graph.nodes[0].data,{text:'old',label:'new label'});
  assert.deepEqual(graph.ops[0],{kind:'update_node',nodeId:'p',patch:{text:'old'}});
});
