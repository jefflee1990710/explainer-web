import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMotionScene } from '../../core/motion/scene';
import { motionSize, runMotion } from './run';
import { renderMotion } from './render';

const persist = async (_: Buffer, path: string) => path;
const scene = parseMotionScene({width:1024,height:576,elements:[{type:'circle',r:40,x:100,y:100}]});
const request = {modelId:'scro:svg-image',clerkUserId:'user',jobIdHex:'id',inputs:{prompt:'Circle',refImages:[],videos:[]},
  node:{type:'model' as const,id:'m',position:{x:0,y:0},data:{resolution:'1k' as const,toolParams:{motionScene:scene,motionLocal:true}}}};

test('local edit renders from a validated frozen scene, never calling Gemini',async()=>{
 const out=await runMotion(request,persist);
 assert.equal(out.outputUrl,'canvas/user/id.png');
 assert.equal(out.motionArtwork.svgUrl,'canvas/user/id.svg');
 assert.equal(out.motionArtwork.lastUrl,out.outputUrl);
 await assert.rejects(runMotion({...request,node:{...request.node,data:{...request.node.data,resolution:'4k'}}},persist),/dimensions/);
});

test('HyperFrames publishes portrait video, artwork and previews without SVG renderer fallback', {skip:process.env.TEST_HYPERFRAMES!=='1'}, async()=>{
 const saved = new Map<string,string>();
 const out = await runMotion({...request,modelId:'scro:hyperframes',
  node:{...request.node,data:{resolution:'720p',durationSeconds:1,aspectRatio:'9:16',toolParams:{motionFps:30,motionMode:'reel',motionBpm:120}}}},
  async(bytes,path,type)=>{assert.ok(bytes.length);saved.set(path,type);return path;}, {
    readCanvasImageBytes:async()=>assert.fail('no images'),
    generateMotionScene:async input=>parseMotionScene({width:input.width,height:input.height,elements:[{type:'circle',r:50,x:100,y:100,keyframes:[{time:1,y:900}]}]}),
    renderMotion:async()=>assert.fail('wrong renderer'),
  });
 assert.equal(out.outputKind,'video');
 assert.equal(saved.get(out.outputUrl),'video/mp4');
 assert.equal(saved.get(out.motionArtwork.firstUrl!),'image/png');
 assert.equal(saved.get(out.motionArtwork.lastUrl!),'image/png');
 assert.equal(saved.get(out.motionArtwork.svgUrl!),'image/svg+xml');
});

test('portrait video follows the quote and passes original vector layers to Gemini',async()=>{
 const out=await runMotion({...request,modelId:'scro:svg-animation',upstreamScene:scene,
  inputs:{...request.inputs,refImages:['https://example.org/a.png']},
  node:{...request.node,data:{resolution:'720p',durationSeconds:1,aspectRatio:'9:16',toolParams:{motionFps:24}}}},persist,{
   readCanvasImageBytes:async()=>Buffer.from('mock'),
   generateMotionScene:async input=>{assert.deepEqual(input.previous,scene);assert.equal(input.images.length,1);
    return parseMotionScene({width:input.width,height:input.height,elements:[{type:'circle',x:50,y:70,r:20,keyframes:[{time:1,x:550}]}]});},renderMotion});
 assert.equal(out.outputUrl,'canvas/user/id.mp4');assert.equal(out.motionArtwork.lastUrl,'canvas/user/id-last.png');
 assert.deepEqual(motionSize(true,'9:16','1080p'),{width:1080,height:1920});
 assert.deepEqual(motionSize(false,'4:5','2k'),{width:1638,height:2048});
});
