import assert from "node:assert/strict";
import test from "node:test";
import { argolinkSeedModel, submitArgolinkSeedImage, submitArgolinkSeedVideo, fetchArgolinkSeedStatus } from "./seed-media";

test("Seed aliases retain model versions", () => {
  assert.equal(argolinkSeedModel("bytedance-seed/seedream-5-0-pro"), "seedream-5.0-pro");
  assert.equal(argolinkSeedModel("bytedance/seedance-2.0-fast"), "seedance-2.0-fast");
  assert.equal(argolinkSeedModel("minimax/hailuo-3"), undefined);
});

test("Seedream edits send references and use the ArgoLink key", async () => {
  const previous = process.env.ARGOLINK_API_KEY;
  process.env.ARGOLINK_API_KEY = "test-argo";
  try {
    const result = await submitArgolinkSeedImage({model:"bytedance-seed/seedream-5-0-pro",prompt:"portrait",aspectRatio:"1:1",resolution:"2k",referenceImageUrls:["https://example.com/a.png"]}, async (url, init) => {
      assert.equal(url, "https://argolink.io/v1/images/edits");
      assert.equal((init?.headers as Record<string,string>).Authorization, "Bearer test-argo");
      assert.deepEqual(JSON.parse(String(init?.body)), {model:"seedream-5.0-pro",prompt:"portrait",aspect_ratio:"1:1",resolution:"2k",n:1,response_format:"url",images:[{image_url:"https://example.com/a.png"}]});
      return Response.json({data:[{url:"https://example.com/out.jpg"}]});
    });
    assert.equal(result.images?.[0]?.url,"https://example.com/out.jpg");
    await assert.rejects(submitArgolinkSeedImage({model:"seedream-5.0-pro",prompt:"portrait",aspectRatio:"1:1",referenceImageUrls:Array.from({length:9},(_,i)=>`https://example.com/${i}`)}), /8/);
  } finally { if(previous === undefined) delete process.env.ARGOLINK_API_KEY; else process.env.ARGOLINK_API_KEY = previous; }
});

test("legacy OpenRouter entry points route Seed requests without an OpenRouter key", async () => {
  const { submitOpenRouterImage, submitOpenRouterCanvasVideo, fetchOpenRouterStatus } = await import("@/service/openrouter/generate");
  const oldArgo = process.env.ARGOLINK_API_KEY;
  const oldOpen = process.env.OPENROUTER_API_KEY;
  process.env.ARGOLINK_API_KEY = "argo-only";
  delete process.env.OPENROUTER_API_KEY;
  try {
    const image = await submitOpenRouterImage({model:"bytedance-seed/seedream-5-0-pro",prompt:"portrait",aspectRatio:"1:1"},{fetch:async url=>{
      assert.equal(url,"https://argolink.io/v1/images/generations");
      return Response.json({data:[{url:"https://example.com/portrait.jpg"}]});
    }});
    assert.equal(image.status,"completed");
    const video = await submitOpenRouterCanvasVideo({model:"bytedance/seedance-2.0",prompt:"walk",aspectRatio:"1:1",referenceImageUrls:["https://example.com/ref.jpg"]},{fetch:async(url,init)=>{
      assert.equal(url,"https://argolink.io/v1/videos/generations");
      assert.equal(JSON.parse(String(init?.body)).input_references.length,1);
      return Response.json({request_id:"canvas-seed"});
    }});
    const done = await fetchOpenRouterStatus(video.status_url!,{fetch:async()=>Response.json({request_id:"canvas-seed",status:"done",video:{url:"https://example.com/video.mp4"}})});
    assert.equal(done.status,"completed");
  } finally {
    if(oldArgo === undefined) delete process.env.ARGOLINK_API_KEY; else process.env.ARGOLINK_API_KEY = oldArgo;
    if(oldOpen === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = oldOpen;
  }
});

test("Seedance submission preserves frames and polls ArgoLink", async () => {
  const previous = process.env.ARGOLINK_API_KEY;
  process.env.ARGOLINK_API_KEY = "test-argo";
  try {
    const frames = [{frame_type:"first_frame",type:"image_url",image_url:{url:"https://example.com/a.jpg"}}];
    const result = await submitArgolinkSeedVideo({model:"bytedance/seedance-2.0",resolution:"720p",frame_images:frames,callback_url:"https://example.com/openrouter-hook"}, async (url,init) => {
      assert.equal(url,"https://argolink.io/v1/videos/generations");
      const body=JSON.parse(String(init?.body));
      assert.equal(body.model,"seedance-2.0");
      assert.deepEqual(body.frame_images,frames);
      assert.equal(body.callback_url,undefined);
      return Response.json({request_id:"seed-job"});
    });
    assert.equal(result.status_url,"https://argolink.io/v1/videos/seed-job");
    const done=await fetchArgolinkSeedStatus(result.status_url!,async()=>Response.json({request_id:"seed-job",status:"done",video:{url:"https://example.com/out.mp4"}}));
    assert.equal(done.status,"completed");
    assert.equal(done.video?.url,"https://example.com/out.mp4");
  } finally { if(previous === undefined) delete process.env.ARGOLINK_API_KEY; else process.env.ARGOLINK_API_KEY = previous; }
});
