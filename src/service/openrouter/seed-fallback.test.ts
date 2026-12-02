import assert from "node:assert/strict";
import test from "node:test";
import { sharedSeedOpenRouterModel } from "./seed-fallback";
import { ArgolinkMediaHttpError } from "@/service/argolink/seed-media";
import { submitOpenRouterImage, submitOpenRouterCanvasVideo, submitOpenRouterClipVideo, fetchOpenRouterStatus } from "./generate";

// HTTP doubles never call paid providers; credentials are isolated to this test process.
process.env.ARGOLINK_API_KEY = "argo-test";
process.env.OPENROUTER_API_KEY = "open-test";
const frame = "https://example.com/frame.jpg";
test("only exact dual-listed models qualify, including normalized aliases", () => {
  for (const version of ["5-0-pro", "5-0-flash", "5-5"]) {
    assert.equal(sharedSeedOpenRouterModel(`openrouter:bytedance-seed/seedream-${version}`, "image"), `bytedance-seed/seedream-${version}`);
  }
  for (const version of ["2.0", "2.0-fast", "2.0-mini", "2.5", "2.5-flash"]) {
    assert.equal(sharedSeedOpenRouterModel(`seedance-${version}`, "video"), `bytedance/seedance-${version}`);
  }
  for (const model of ["seedream-4.5", "seedream-5.0-lite", "seedream-99", "argolink:magi-2", "magi-2", "heygen/avatar-iv", "seedance-99"]) {
    assert.equal(sharedSeedOpenRouterModel(model, "image"), undefined);
    assert.equal(sharedSeedOpenRouterModel(model, "video"), undefined);
  }
});

const canvas = { model: "bytedance/seedance-2.5", prompt: "walk", aspectRatio: "16:9", durationSeconds: 12, resolution: "720p", startImageUrl: frame };

test("503 service unavailable falls back once to the same OpenRouter model with rebuilt frames and callback", async () => {
  const calls: string[] = [];
  const result = await submitOpenRouterCanvasVideo(canvas, { callbackUrl: "https://example.com/hook", fetch: async (url, init) => {
    calls.push(String(url));
    const body = JSON.parse(String(init?.body));
    if (calls.length === 1) {
      assert.equal(body.aspect_ratio, "adaptive");
      return Response.json({ error: { message: "Service temporarily unavailable", code: "service_unavailable" } }, { status: 503 });
    }
    assert.equal(url, "https://openrouter.ai/api/v1/videos");
    assert.equal(body.model, canvas.model);
    assert.equal(body.aspect_ratio, "16:9");
    assert.equal(body.duration, 12);
    assert.equal(body.resolution, "720p");
    assert.equal(body.callback_url, "https://example.com/hook");
    assert.deepEqual(body.frame_images, [{ type: "image_url", image_url: { url: frame }, frame_type: "first_frame" }]);
    return Response.json({ id: "or-job", status: "queued" }, { status: 202 });
  } });
  assert.equal(calls.length, 2);
  assert.equal(result.status_url, "https://openrouter.ai/api/v1/videos/or-job");
  await fetchOpenRouterStatus(result.status_url!, { fetch: async (url, init) => {
    assert.equal(url, result.status_url);
    assert.equal((init?.headers as Record<string, string>).Authorization, "Bearer open-test");
    return Response.json({ id: "or-job", status: "completed", urls: ["https://example.com/out.mp4"] });
  } });
});

test("Seedream aliases fallback once with original references and provider resolution", async () => {
  let calls = 0;
  const result = await submitOpenRouterImage({ model: "openrouter:bytedance-seed/seedream-5-5", prompt: "portrait", aspectRatio: "1:1", resolution: "4k", referenceImageUrls: [frame] }, { fetch: async (url, init) => {
    calls++;
    if (calls === 1) return Response.json({ error: "rate limit exceeded" }, { status: 429 });
    assert.equal(url, "https://openrouter.ai/api/v1/images");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, "bytedance-seed/seedream-5-5");
    assert.equal(body.resolution, "2K");
    assert.deepEqual(body.input_references, [{ type: "image_url", image_url: { url: frame } }]);
    return Response.json({ data: [{ url: "https://example.com/out.jpg" }] });
  } });
  assert.equal(calls, 2);
  assert.equal(result.status, "completed");
});

test("clip entry falls back preserving same Seedance model", async () => {
  let calls = 0;
  await submitOpenRouterClipVideo({ model: "bytedance/seedance-2.5", prompt: "walk", aspectRatio: "9:16", durationSeconds: 12, startImageUrl: frame }, { callbackUrl: null, fetch: async (_url, init) => {
    if (++calls === 1) return Response.json({ error: "Bad gateway: service unavailable" }, { status: 502 });
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, "bytedance/seedance-2.5");
    assert.equal(body.aspect_ratio, "9:16");
    assert.equal(body.duration, 12);
    return Response.json({ id: "clip" }, { status: 202 });
  } });
  assert.equal(calls, 2);
});

test("ambiguous acceptance, validation, moderation, auth and network failures never resubmit", async () => {
  const failures = [
    () => Response.json({ error: "invalid request" }, { status: 400 }),
    () => Response.json({ error: "unauthorized" }, { status: 401 }),
    () => Response.json({ error: "content moderation rejected" }, { status: 503 }),
    () => Response.json({ error: "validation failed" }, { status: 429 }),
    () => Response.json({ request_id: "accepted", error: "service unavailable" }, { status: 503 }),
    () => Response.json({ error: "internal processing failed" }, { status: 500 }),
    () => Response.json({ error: "unknown" }, { status: 504 }),
    () => Response.json({ data: { request_id: "accepted", error: "service unavailable" } }, { status: 503 }),
    () => Response.json({ error: "Unauthorized: service unavailable" }, { status: 503 }),
    () => Response.json({ error: "Service Unavailable", data: [{ url: "https://example.com/image.jpg" }] }, { status: 503 }),
    () => Response.json({}),
    () => { throw new TypeError("fetch failed"); },
    () => { throw new DOMException("timed out", "TimeoutError"); },
  ];
  for (const failure of failures) {
    let calls = 0;
    await assert.rejects(submitOpenRouterCanvasVideo(canvas, { fetch: async () => { calls++; return failure(); } }));
    assert.equal(calls, 1);
  }
});

test("OpenRouter rejection ends fallback without a third job or alternate model", async () => {
  let calls = 0;
  await assert.rejects(submitOpenRouterClipVideo({ model: "bytedance/seedance-2.0", prompt: "walk", aspectRatio: "16:9", durationSeconds: 5, startImageUrl: frame }, { fetch: async () => {
    if (++calls === 1) return Response.json({ error: "Service Unavailable" }, { status: 503 });
    return Response.json({ error: "InputImageSensitiveContentDetected.PrivacyInformation" }, { status: 400 });
  } }), /PrivacyInformation/);
  assert.equal(calls, 2);
});

test("native and prefixed aliases preserve long durations before falling back", async () => {
  for (const model of ["seedance-2.5", "openrouter:bytedance/seedance-2.5"]) {
    let calls = 0;
    await submitOpenRouterCanvasVideo({ ...canvas, model, durationSeconds: 30 }, { fetch: async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.duration, 30);
      if (++calls === 1) return Response.json({ error: "Service Unavailable" }, { status: 503 });
      assert.equal(body.model, "bytedance/seedance-2.5");
      return Response.json({ id: "alias-job" });
    } });
    assert.equal(calls, 2);
  }
});

test("raw gateway errors preserve HTTP evidence and shared reference-mode fallback keeps all media", async () => {
  for (const status of [429, 502, 503, 504]) {
    let calls = 0;
    await submitOpenRouterCanvasVideo({ ...canvas, startImageUrl: undefined, referenceImageUrls: [frame], audioUrl: "https://example.com/audio.mp3", videoUrl: "https://example.com/ref.mp4" }, { fetch: async (_url, init) => {
      if (++calls === 1) return new Response("Service Unavailable", { status });
      const body = JSON.parse(String(init?.body));
      assert.deepEqual(body.input_references, [
        { type: "image_url", image_url: { url: frame } },
        { type: "audio_url", audio_url: { url: "https://example.com/audio.mp3" } },
        { type: "video_url", video_url: { url: "https://example.com/ref.mp4" } },
      ]);
      return Response.json({ id: `or-${status}` });
    } });
    assert.equal(calls, 2);
  }
  await assert.rejects(submitOpenRouterCanvasVideo(canvas, { fetch: async () => new Response("Service Unavailable", { status: 401 }) }), error => {
    assert.ok(error instanceof ArgolinkMediaHttpError);
    assert.equal(error.status, 401);
    assert.equal(error.message, "Service Unavailable");
    assert.equal(error.operation, "submit");
    return true;
  });
});

test("local validation and missing fallback credentials do not submit extra jobs", async () => {
  let calls = 0;
  await assert.rejects(submitOpenRouterCanvasVideo({ ...canvas, referenceImageUrls: [frame] }, { fetch: async () => { calls++; return Response.json({}); } }));
  assert.equal(calls, 0);
  await assert.rejects(submitOpenRouterImage({ model: "seedream-4.5", prompt: "portrait", aspectRatio: "1:1" }, { fetch: async () => { calls++; return Response.json({}); } }));
  assert.equal(calls, 0);
  const key = process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  try {
    await assert.rejects(submitOpenRouterCanvasVideo(canvas, { fetch: async () => { calls++; return Response.json({ error: "Service Unavailable" }, { status: 503 }); } }), /Service Unavailable/);
    assert.equal(calls, 1);
  } finally { process.env.OPENROUTER_API_KEY = key; }
});

test("accepted Argo jobs and polling errors never switch providers", async () => {
  const result = await submitOpenRouterCanvasVideo(canvas, { fetch: async () => Response.json({ request_id: "argo-job" }) });
  assert.equal(result.status_url, "https://argolink.io/v1/videos/argo-job");
  let calls = 0;
  await assert.rejects(fetchOpenRouterStatus(result.status_url!, { fetch: async (url, init) => {
    calls++;
    assert.equal(url, result.status_url);
    assert.equal((init?.headers as Record<string, string>).Authorization, "Bearer argo-test");
    return Response.json({ error: "Service temporarily unavailable" }, { status: 503 });
  } }));
  assert.equal(calls, 1);
});

test("sync images do not retry ambiguous results or OpenRouter network failures", async () => {
  for (const initial of [() => Response.json({}), () => { throw new TypeError("fetch failed"); }]) {
    let calls = 0;
    await assert.rejects(submitOpenRouterImage({ model: "bytedance-seed/seedream-5-0-pro", prompt: "portrait", aspectRatio: "1:1" }, { fetch: async () => { calls++; return initial(); } }));
    assert.equal(calls, 1);
  }
  let calls = 0;
  await assert.rejects(submitOpenRouterImage({ model: "bytedance-seed/seedream-5-0-pro", prompt: "portrait", aspectRatio: "1:1" }, { fetch: async () => {
    if (++calls === 1) return Response.json({ error: "Service unavailable" }, { status: 503 });
    throw new TypeError("fetch failed");
  } }));
  assert.equal(calls, 2);
});
