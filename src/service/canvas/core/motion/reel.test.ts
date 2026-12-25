import assert from 'node:assert/strict';
import test from 'node:test';
import { alignReelScene, reelSettings } from './reel';
import { parseMotionScene } from './scene';
import { motionRestrictionIssues } from '../motion-restrictions';
import { MOTION_STATIC_MODELS } from '../../catalog/motion-models';

test('reel defaults and strict validation are shared with graph preflight',()=>{
  assert.deepEqual(reelSettings({},true),{enabled:false,bpm:120});
  assert.deepEqual(reelSettings({motionMode:'reel'},true),{enabled:true,bpm:120});
  for(const params of [{motionMode:'invalid'},{motionBpm:'120'},{motionBpm:0},{motionBpm:120.5},{motionBpm:241}]) {
    assert.throws(()=>reelSettings(params,true));
    const spec=MOTION_STATIC_MODELS.find(s=>s.id==='scro:hyperframes')!;
    assert.ok(motionRestrictionIssues({id:'h',type:'model',position:{x:0,y:0},data:{toolParams:params}},spec,[],false).length);
  }
  assert.throws(()=>reelSettings({motionMode:'reel'},false));
});

test('quarter beats round to frames and merge coincident properties without mutating source',()=>{
  const scene=parseMotionScene({elements:[{type:'circle',r:10,keyframes:[{time:0.12,x:20},{time:0.13,y:30},{time:0.88,x:40},{time:1,opacity:0}]}]});
  const result=alignReelScene(scene,1,30,120);
  const keys=result.elements[0].keyframes!;
  assert.deepEqual(keys.map(k=>k.time),[4/30,26/30,1]);
  assert.equal(keys[0].x,20); assert.equal(keys[0].y,30);
  assert.equal(scene.elements[0].keyframes!.length,4);
  for(const fps of [24,30,60])for(const bpm of [40,97,120,240]){
    const aligned=alignReelScene(scene,1,fps,bpm).elements[0].keyframes!;
    assert.ok(aligned.every((k,i)=>k.time<=1 && (!i || k.time>aligned[i-1].time) && Math.abs(k.time*fps-Math.round(k.time*fps))<1e-8));
  }
});
