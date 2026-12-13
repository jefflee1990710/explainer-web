import assert from "node:assert/strict";
import test from "node:test";
import { argolinkSeedModel, argolinkSeedVideoBody, submitArgolinkSeedImage, submitArgolinkSeedVideo, fetchArgolinkSeedStatus } from "./seed-media";

test("Seed aliases retain model versions", () => {
  assert.equal(argolinkSeedModel("bytedance-seed/seedream-5-0-pro"), "seedream-5.0-pro");
  assert.equal(argolinkSeedModel("bytedance/seedance-2.0-fast"), "seedance-2.0-fast");
  assert.equal(argolinkSeedModel("minimax/hailuo-3"), undefined);
});

test("Seedance frame ratios and reference modes follow each provider model", () => {
  for (const model of ["seedance-2.5", "seedance-2.5-flash"]) {
    for (const frames of [
      { start_image: { url: "https://example.com/first.jpg" } },
      { frame_images: [{ frame_type: "first_frame" }, { frame_type: "last_frame" }] },
    ]) {
      const body = argolinkSeedVideoBody({ model, aspect_ratio: "16:9", size: "1280x720", ...frames });
      assert.equal(body.aspect_ratio, "adaptive");
      assert.equal(body.size, undefined);
      assert.throws(() => argolinkSeedVideoBody({ model, ...frames, reference_images: [{ url: "https://example.com/ref.jpg" }] }), /首尾幀/);
    }
    assert.doesNotThrow(() => argolinkSeedVideoBody({ model, audio_urls: ["https://example.com/audio.mp3"], duration: 30 }));
  }
  for (const model of ["seedance-2.0", "seedance-2.0-fast", "seedance-2.0-mini"]) {
    assert.equal(argolinkSeedVideoBody({ model, image_url: "https://example.com/first.jpg", aspect_ratio: "4:3" }).aspect_ratio, "4:3");
    assert.throws(() => argolinkSeedVideoBody({ model, audio_urls: ["https://example.com/audio.mp3"] }), /至少/);
    assert.throws(() => argolinkSeedVideoBody({ model, duration: 16 }), /4–15/);
  }
  assert.throws(() => argolinkSeedVideoBody({ model: "seedance-2.5-flash", resolution: "1080p" }), /不支援/);
  assert.throws(() => argolinkSeedVideoBody({ model: "seedance-2.5", end_image: { url: "https://example.com/last.jpg" } }), /起始圖/);
  assert.throws(() => argolinkSeedVideoBody({ model: "seedance-2.0", aspect_ratio: "21:9", duration: 3 }), /4–15/);
  assert.throws(() => argolinkSeedVideoBody({ model: "seedance-2.5", aspect_ratio: "adaptive" }), /比例/);
});

test("normal entry points preserve Seed ratios, resolutions and adaptive frame modes", async () => {
  const { openRouterCanvasVideoBody, openRouterClipVideoBody } = await import("@/service/openrouter/generate");
  assert.equal(openRouterClipVideoBody({
    model: "bytedance/seedance-2.5-flash", prompt: "walk", aspectRatio: "9:16",
    durationSeconds: 30, startImageUrl: "https://example.com/start.jpg",
  }).aspect_ratio, "adaptive");
  const body = openRouterCanvasVideoBody({
    model: "bytedance/seedance-2.5", aspectRatio: "21:9", resolution: "4k", durationSeconds: 30,
  });
  assert.equal(body.aspect_ratio, "21:9");
  assert.ok(body.resolution);
  assert.equal(body.resolution.toLowerCase(), "4k");
  assert.equal(body.duration, 30);
  const { canvasNodeDataSchema } = await import("@/model/canvas");
  assert.equal(canvasNodeDataSchema.safeParse({ aspectRatio: "9:21", resolution: "480p" }).success, true);
});

test("all Seedance reference caps accept their boundary and reject overflow", () => {
  for (const [model, images, videos, audios] of [
    ["seedance-2.0", 9, 3, 3], ["seedance-2.0-fast", 9, 3, 3], ["seedance-2.0-mini", 9, 3, 3],
    ["seedance-2.5", 30, 10, 10], ["seedance-2.5-flash", 10, 5, 5],
  ] as const) {
    const references = {
      reference_images: Array(images).fill({ url: "https://example.com/ref.jpg" }),
      reference_videos: Array(videos).fill({ url: "https://example.com/ref.mp4" }),
      reference_audios: Array(audios).fill({ url: "https://example.com/ref.mp3" }),
    };
    assert.doesNotThrow(() => argolinkSeedVideoBody({ model, ...references }));
    for (const key of ["reference_images", "reference_videos", "reference_audios"] as const) {
      assert.throws(() => argolinkSeedVideoBody({ model, ...references, [key]: [...references[key], references[key][0]] }), /上限/);
    }
  }
  assert.equal(argolinkSeedModel("openrouter:bytedance-seed/seedream-5-5"), "seedream-5.5");
});

test("all supported Seedream models preserve eight references and normalize saved 4K", async () => {
  const previous = process.env.ARGOLINK_API_KEY;
  process.env.ARGOLINK_API_KEY = "test-argo";
  try {
    for (const model of ["seedream-5.0-pro", "seedream-5.0-flash", "seedream-5.5"]) {
      const referenceImageUrls = Array.from({ length: 8 }, (_, index) => `https://example.com/${index}.jpg`);
      const result = await submitArgolinkSeedImage({
        model, prompt: "portrait", aspectRatio: "9:21", resolution: "4k", referenceImageUrls,
      }, async (url, init) => {
        assert.equal(url, "https://argolink.io/v1/images/edits");
        const body = JSON.parse(String(init?.body));
        assert.equal(body.model, model);
        assert.equal(body.images.length, 8);
        assert.equal(body.aspect_ratio, "9:21");
        assert.equal(body.resolution, "2k");
        assert.equal(body.n, 1);
        return Response.json({ data: [{ b64_json: "aW1hZ2U=" }] });
      });
      const mime = model === "seedream-5.5" ? "image/png" : "image/jpeg";
      assert.equal(result.images?.[0]?.url, `data:${mime};base64,aW1hZ2U=`);
      await assert.rejects(submitArgolinkSeedImage({
        model, prompt: "portrait", aspectRatio: "1:1", referenceImageUrls: [...referenceImageUrls, "https://example.com/ninth.jpg"],
      }), /8/);
    }
    for (const model of ["seedream-5.0-lite", "seedream-4.5"]) {
      await assert.rejects(submitArgolinkSeedImage({ model, prompt: "portrait", aspectRatio: "1:1" }), /未提供圖片模型/);
    }
  } finally {
    if (previous === undefined) delete process.env.ARGOLINK_API_KEY;
    else process.env.ARGOLINK_API_KEY = previous;
  }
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

test("Seedance 2.5 canvas HTTP requests preserve adaptive first-frame mode", async () => {
  const { submitOpenRouterCanvasVideo } = await import("@/service/openrouter/generate");
  const previous = process.env.ARGOLINK_API_KEY;
  process.env.ARGOLINK_API_KEY = "test-argo";
  try {
    for (const model of ["bytedance/seedance-2.5", "bytedance/seedance-2.5-flash"]) {
      for (const endImageUrl of [undefined, "https://example.com/end.jpg"]) {
        // Assert the serialized HTTP body, not just the intermediate UI/body builder.
        const result = await submitOpenRouterCanvasVideo({
          model, prompt: "walk", aspectRatio: "16:9", durationSeconds: 5,
          resolution: "720p", startImageUrl: "https://example.com/start.jpg", endImageUrl,
        }, { fetch: async (url, init) => {
          assert.equal(url, "https://argolink.io/v1/videos/generations");
          assert.equal(init?.method, "POST");
          const body = JSON.parse(String(init?.body));
          assert.equal(body.model, model.replace("bytedance/", ""));
          assert.equal(body.aspect_ratio, "adaptive");
          for (const field of ["ratio", "size", "callback_url"]) assert.equal(field in body, false);
          assert.deepEqual(body.frame_images, [
            { type: "image_url", image_url: { url: "https://example.com/start.jpg" }, frame_type: "first_frame" },
            ...(endImageUrl ? [{ type: "image_url", image_url: { url: endImageUrl }, frame_type: "last_frame" }] : []),
          ]);
          return Response.json({ request_id: "adaptive-canvas-job" });
        } });
        assert.equal(result.status_url, "https://argolink.io/v1/videos/adaptive-canvas-job");
      }
    }
    // Legacy aliases must not reintroduce a fixed ratio at JSON serialization.
    await submitArgolinkSeedVideo({
      model: "seedance-2.5-flash", aspect_ratio: "16:9", ratio: "4:3", size: "1280x720",
      image_url: "https://example.com/start.jpg",
    }, async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.aspect_ratio, "adaptive");
      assert.equal("ratio" in body, false);
      assert.equal("size" in body, false);
      return Response.json({ request_id: "adaptive-alias-job" });
    });
  } finally {
    if (previous === undefined) delete process.env.ARGOLINK_API_KEY;
    else process.env.ARGOLINK_API_KEY = previous;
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
