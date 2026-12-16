import assert from "node:assert/strict";
import { test } from "node:test";
import { generateArgolinkAudio } from "./audio";

const input = { model: "seed-audio-1.0", prompt: " A warm narrator over piano " };
const output = { audio: "aGVsbG8=", url: "http://127.0.0.1/private", duration: 10.2, original_duration: 10.01 };
const mocked = (body: unknown, status = 200): typeof fetch => async () => Response.json(body, { status });

test("Seed Audio sends Bearer auth and text-only MP3 body, preferring inline audio", async () => {
  let calls = 0;
  const result = await generateArgolinkAudio(input, { apiKey: " seed-key ", fetch: async (url, init) => {
    calls++;
    assert.equal(String(url), "https://argolink.io/api/v3/tts/create");
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer seed-key");
    assert.equal(init?.redirect, "error");
    assert.ok(init?.signal instanceof AbortSignal);
    assert.deepEqual(JSON.parse(String(init?.body)), { model: input.model, text_prompt: input.prompt, audio_config: { format: "mp3" } });
    return Response.json(output);
  } });
  assert.equal(calls, 1);
  assert.equal(Buffer.from(result.data).toString(), "hello");
  assert.equal(result.mimeType, "audio/mpeg");
  assert.equal(result.durationSeconds, 10.2);
  assert.equal(result.billedSeconds, 11);
});

test("Seed Audio validates model, prompt limit and credentials before submitting", async () => {
  const deps = { apiKey: "key", fetch: (async () => { assert.fail("must not submit"); }) as typeof fetch };
  await assert.rejects(generateArgolinkAudio({ ...input, model: "unknown" }, deps), /模型/);
  for (const prompt of [" ", "a".repeat(3001)]) {
    await assert.rejects(generateArgolinkAudio({ ...input, prompt }, deps), /3000/);
  }
  await assert.rejects(generateArgolinkAudio(input, { ...deps, apiKey: "" }), /ARGOLINK_API_KEY/);
  await generateArgolinkAudio({ ...input, prompt: "a".repeat(3000) }, { apiKey: "key", fetch: mocked(output) });
});

test("Seed Audio requires valid original duration and bills its ceiling", async () => {
  for (const original_duration of [undefined, null, "10", 0, -1, 120.01]) {
    await assert.rejects(generateArgolinkAudio(input, { apiKey: "key", fetch: mocked({ ...output, original_duration }) }), /original_duration/);
  }
  for (const original_duration of [0.1, 120]) {
    const result = await generateArgolinkAudio(input, { apiKey: "key", fetch: mocked({ audio: output.audio, original_duration }) });
    assert.equal(result.durationSeconds, original_duration);
    assert.equal(result.billedSeconds, Math.ceil(original_duration));
  }
  await assert.rejects(generateArgolinkAudio(input, { apiKey: "key", fetch: mocked({ ...output, duration: 121 }) }), /duration/);
});

test("Seed Audio rejects provider failures and malformed responses", async () => {
  for (const [body, status, error] of [
    [{ error: { message: "No credits" } }, 402, /No credits/],
    [{ status: "failed", message: "Moderated" }, 200, /Moderated/],
    [{ ...output, audio: "%%%=" }, 200, /base64/],
    [{ ...output, audio: 42 }, 200, /base64/],
    [{ ...output, audio: "A".repeat(40 * 1024 * 1024 + 4) }, 200, /30 MB/],
  ] as Array<[unknown, number, RegExp]>) {
    await assert.rejects(generateArgolinkAudio(input, { apiKey: "key", fetch: mocked(body, status) }), error);
  }
  await assert.rejects(generateArgolinkAudio(input, { apiKey: "key", fetch: async () => new Response("invalid", { status: 502 }) }), /502/);
});

test("Seed Audio only downloads HTTPS ArgoLink URLs without credentials or redirects", async () => {
  for (const url of ["http://argolink.io/a.mp3", "https://argolink.io.evil.test/a", "https://localhost/a", "https://user:pass@argolink.io/a", "https://argolink.io:8443/a", "file:///tmp/audio", undefined]) {
    let calls = 0;
    await assert.rejects(generateArgolinkAudio(input, { apiKey: "key", fetch: async () => {
      calls++;
      return Response.json({ original_duration: 1, url });
    } }), /網址/);
    assert.equal(calls, 1);
  }
  let calls = 0;
  const result = await generateArgolinkAudio(input, { apiKey: "key", fetch: async (url, init) => {
    if (++calls === 1) return Response.json({ original_duration: 1, url: "https://cdn.argolink.io/audio.mp3" });
    assert.equal(String(url), "https://cdn.argolink.io/audio.mp3");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("Authorization"), null);
    return new Response("hello", { headers: { "Content-Type": "audio/mpeg" } });
  } });
  assert.equal(Buffer.from(result.data).toString(), "hello");
});

test("Seed Audio bounds downloaded bytes and rejects download errors", async () => {
  for (const response of [
    new Response("redirect", { status: 302 }),
    new Response("html", { headers: { "Content-Type": "text/html" } }),
    new Response("", { headers: { "Content-Type": "audio/mpeg" } }),
    new Response("too big", { headers: { "Content-Length": String(30 * 1024 * 1024 + 1) } }),
    new Response(new Uint8Array(30 * 1024 * 1024 + 1)),
  ]) {
    let calls = 0;
    await assert.rejects(generateArgolinkAudio(input, { apiKey: "key", fetch: async () => {
      return ++calls === 1 ? Response.json({ original_duration: 1, url: "https://argolink.io/audio.mp3" }) : response;
    } }), /下載失敗|格式|為空|過大/);
  }
});

test("Seed Audio never retries transport failures", async () => {
  let calls = 0;
  await assert.rejects(generateArgolinkAudio(input, { apiKey: "key", fetch: async () => { calls++; throw new Error("timeout"); } }), /timeout/);
  assert.equal(calls, 1);
});
