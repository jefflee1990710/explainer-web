import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCanvasFlowRefresh } from './canvas-flow-refresh';
import type { CanvasProjectDto } from '@/model/canvas-dto';

test('idle observer adopts another member running flow, progress and stop without touching graph or viewport',()=>{
 const state={running:false,wave:null as {current:number;total:number}|null,settled:null as 'finished'|'stopped'|null,failures:[] as string[]};
 const setters={setIsFlowRunning:(v:boolean)=>{state.running=v;},setFlowWaveProgress:(v:typeof state.wave)=>{state.wave=v;},setFlowSettled:(v:typeof state.settled)=>{state.settled=v;},setRunFailureIds:(v:string[])=>{state.failures=v;}};
 const graph={local:'dirty edit'},viewport={x:42,y:8,zoom:2};
 const run={flowRunId:'a',status:'running',currentWave:1,totalWaves:3,failedNodeIds:[]} as unknown as NonNullable<CanvasProjectDto['activeFlowRun']>;
 applyCanvasFlowRefresh(run,setters);
 assert.equal(state.running,true);assert.deepEqual(state.wave,{current:1,total:3});
 applyCanvasFlowRefresh({...run,currentWave:2,failedNodeIds:['n']},setters);
 assert.deepEqual(state.wave,{current:2,total:3});assert.deepEqual(state.failures,['n']);
 applyCanvasFlowRefresh({...run,status:'stopped'},setters);
 assert.equal(state.running,false);assert.equal(state.settled,'stopped');
 applyCanvasFlowRefresh({...run,status:'completed'},setters);
 assert.equal(state.settled,'finished');
 assert.deepEqual(graph,{local:'dirty edit'});assert.deepEqual(viewport,{x:42,y:8,zoom:2});
});
