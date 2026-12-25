import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { hyperframesDocument, renderHyperframes } from './hyperframes';
import { parseMotionScene } from '../../core/motion/scene';

const input = { duration:1, fps:24, loop:false, transparent:false, scene:parseMotionScene({width:320,height:180,background:'#101020',elements:[
  {type:'rect',x:0,y:0,width:80,height:80,fill:'#ff0000',keyframes:[{time:1,x:200}]},
  {type:'text',y:150,text:'</script><script>alert(1)</script>'},
]}) };

test('HyperFrames uses one fixed frame source with escaped text and bounded timing',()=>{
  const html=hyperframesDocument(input);
  assert.equal(html.match(/<script>/g)?.length,1);
  assert.match(html,/&lt;script&gt;/);
  assert.match(html,/registerFrameSource/);
  assert.match(html,/translate\(200 0\)/);
  assert.throws(()=>hyperframesDocument({...input,duration:31}));
  assert.throws(()=>hyperframesDocument({...input,fps:120}));
});

// Opt in only where Chrome and system FFmpeg are installed.
for(const transparent of [false,true]) test(`HyperFrames renders moving ${transparent?'WebM':'MP4'} frames`,{skip:process.env.TEST_HYPERFRAMES!=='1'},async()=>{
  const result=await renderHyperframes({...input,transparent,scene:{...input.scene,background:transparent?'transparent':'#101020'}});
  assert.equal(result.contentType,transparent?'video/webm':'video/mp4');
  const pixel=(frame:Buffer)=>sharp(frame).ensureAlpha().extract({left:25,top:25,width:1,height:1}).raw().toBuffer();
  const first=await pixel(result.first!), last=await pixel(result.last!);
  assert.ok(first[0]>200 && first[3]>200);
  assert.ok(transparent?last[3]<10:last[0]<50);
});
