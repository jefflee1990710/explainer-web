import assert from "node:assert/strict";
import test from "node:test";
import {
  assertHiggsfieldCanvasStatusUrl,
  fetchHiggsfieldCanvasVideo,
  higgsfieldCanvasVideoRequest,
  HIGGSFIELD_KLING_45_MODEL,
  submitHiggsfieldCanvasVideo,
} from "./canvas-video";

const base = { model: HIGGSFIELD_KLING_45_MODEL, prompt: "A paper boat" };
const statusUrl = "https://api.higgsfield.ai/requests/request-123/status";

test("Kling 4.5 full-quality T2V uses verified fields, default five seconds and all six ratios", () => {
  for (const aspectRatio of ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]) {
    assert.deepEqual(higgsfieldCanvasVideoRequest({ ...base, aspectRatio }), {
      endpoint: `${base.model}/text-to-video`,
      input: { draft: false, duration: 5, resolution: "1080p", prompt: base.prompt, aspect_ratio: aspectRatio },
    });
  }
});

test('draft requests use 480p and finalization sends only the original request ID', () => {
  for (const startImageUrl of [undefined, 'https://cdn.example/start.jpg']) {
    const request = higgsfieldCanvasVideoRequest({ ...base, startImageUrl, resolution: '480p' });
    assert.ok('draft' in request.input);
    assert.equal(request.input.draft, true);
    assert.equal(request.input.resolution, '480p');
    assert.equal(request.endpoint, `${base.model}/${startImageUrl ? 'image' : 'text'}-to-video`);
  }
  const finalizeDraftId = 'b4ccfb38-71fa-409c-9b74-59b10acf5997';
  assert.deepEqual(higgsfieldCanvasVideoRequest({ ...base, finalizeDraftId }), {
    endpoint: `${base.model}/finalize-draft`, input: { draft_id: finalizeDraftId },
  });
});

test("I2V sends documented end_image_url and omits aspect ratio, with optional prompt", () => {
  const result = higgsfieldCanvasVideoRequest({
    model: base.model, startImageUrl: "https://cdn.example/start.jpg", endImageUrl: "https://cdn.example/end.jpg",
    aspectRatio: "adaptive", durationSeconds: 45,
  });
  assert.deepEqual(result, {
    endpoint: `${base.model}/image-to-video`,
    input: { draft: false, duration: 45, resolution: "1080p", image_url: "https://cdn.example/start.jpg", end_image_url: "https://cdn.example/end.jpg" },
  });
});

test("provider boundary rejects unsupported duration, quality, refs, models and missing inputs", () => {
  for (const durationSeconds of [0, 2, 46, 3.5, NaN]) {
    assert.throws(() => higgsfieldCanvasVideoRequest({ ...base, durationSeconds }), /整數秒/);
  }
  const { input } = higgsfieldCanvasVideoRequest({ ...base, durationSeconds: 3 });
  assert.ok('duration' in input);
  assert.equal(input.duration, 3);
  for (const input of [
    { ...base, model: "other" }, { ...base, resolution: "720p" },
    { ...base, referenceImageUrls: ["https://cdn.example/ref.jpg"] },
    { ...base, videoUrl: "https://cdn.example/ref.mp4" }, { ...base, audioUrl: "https://cdn.example/ref.mp3" },
    { ...base, endImageUrl: "https://cdn.example/end.jpg" }, { ...base, aspectRatio: "3:2" },
    { ...base, prompt: " " }, { ...base, prompt: "x".repeat(52001) },
  ]) assert.throws(() => higgsfieldCanvasVideoRequest(input));
});

test("submission uses injected SDK without polling or webhook and normalizes every SDK status", async () => {
  for (const status of ["queued", "in_progress", "completed", "failed", "nsfw"] as const) {
    const result = await submitHiggsfieldCanvasVideo(base, {
      getClient: () => ({ configure: () => {}, subscribe: async (endpoint, options) => {
        assert.equal(endpoint, `${base.model}/text-to-video`);
        assert.equal(options.withPolling, false);
        assert.equal(options.webhook, undefined);
        return { request_id: "request-123", status_url: statusUrl, cancel_url: "", status, video: { url: "https://cdn.example/result.mp4" } };
      } }),
    });
    assert.equal(result.status, status);
    assert.equal(result.status_url, statusUrl);
    assert.equal(result.video?.url, "https://cdn.example/result.mp4");
  }
});

test("status guard rejects credential leakage, spoofed hosts, non-status paths and redirects", async () => {
  for (const url of [
    "https://evil.example/requests/id/status", "https://api.higgsfield.ai.evil.example/requests/id/status",
    "http://api.higgsfield.ai/requests/id/status", "https://user:pass@api.higgsfield.ai/requests/id/status",
    "https://api.higgsfield.ai/requests/id/status?redirect=https://evil.example", "https://api.higgsfield.ai/arbitrary",
    "https://api.higgsfield.ai:444/requests/id/status",
  ]) {
    let called = false;
    await assert.rejects(fetchHiggsfieldCanvasVideo(url, { getCredentials: () => "secret", fetch: async () => { called = true; throw new Error("must not fetch"); } }));
    assert.equal(called, false);
  }
  assert.equal(assertHiggsfieldCanvasStatusUrl("https://platform.higgsfield.ai/requests/id/status"), "https://platform.higgsfield.ai/requests/id/status");
  const result = await fetchHiggsfieldCanvasVideo(statusUrl, {
    getCredentials: () => "id:secret",
    fetch: async (url, options) => {
      assert.equal(url, statusUrl);
      assert.deepEqual(options?.headers, { Authorization: "Key id:secret" });
      assert.equal(options?.redirect, "error");
      return Response.json({ request_id: "request-123", status: "completed", video: { url: "https://cdn.example/result.mp4" } });
    },
  });
  assert.equal(result.status, "completed");
  assert.equal(result.status_url, statusUrl);
});

test('polling treats cancellation as terminal and rejects another job’s output', async () => {
  const poll = (request_id: string, status: string) => fetchHiggsfieldCanvasVideo(statusUrl, {
    getCredentials: () => 'mock', fetch: async () => Response.json({request_id, status}),
  });
  assert.equal((await poll('request-123','canceled')).status, 'failed');
  await assert.rejects(poll('different','completed'), /任務識別碼/);
});

test("polling rejects missing credentials, HTTP failures and malformed statuses with injected fetch", async () => {
  await assert.rejects(fetchHiggsfieldCanvasVideo(statusUrl, { getCredentials: () => "", fetch: async () => { throw new Error("must not fetch"); } }), /API key/);
  await assert.rejects(fetchHiggsfieldCanvasVideo(statusUrl, { getCredentials: () => "id:secret", fetch: async () => new Response(null, { status: 503 }) }), /503/);
  await assert.rejects(fetchHiggsfieldCanvasVideo(statusUrl, { getCredentials: () => "id:secret", fetch: async () => Response.json({ request_id: "id", status: "unknown" }) }), /無效/);
});
