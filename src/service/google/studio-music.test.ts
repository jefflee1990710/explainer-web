import assert from "node:assert/strict";
import { test } from "node:test";
import { generateGoogleStudioMusic } from "./studio-music";

const audio = { type: "audio", data: "aGVsbG8=", mime_type: "audio/mpeg" };
const output = (part: unknown = audio) => ({ status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: "lyrics" }, part] }] });
const mocked = (body: unknown, status = 200): typeof fetch => async () => Response.json(body, { status });

for (const model of ["lyria-4", "lyria-3.5", "lyria-3-clip-preview"]) {
  test(`${model} posts a synchronous text interaction with Google authentication`, async () => {
    let calls = 0;
    const result = await generateGoogleStudioMusic({ model, prompt: " Piano with soft rain " }, {
      apiKey: " studio-key ",
      fetch: async (url, init) => {
        calls++;
        assert.equal(String(url), "https://generativelanguage.googleapis.com/v1beta/interactions");
        assert.equal(init?.method, "POST");
        assert.equal(new Headers(init?.headers).get("x-goog-api-key"), "studio-key");
        assert.equal(new Headers(init?.headers).get("Api-Revision"), "2026-05-20");
        assert.equal(init?.redirect, "error");
        assert.ok(init?.signal instanceof AbortSignal);
        assert.deepEqual(JSON.parse(String(init?.body)), { model, input: " Piano with soft rain " });
        return Response.json(output());
      },
    });
    assert.equal(calls, 1);
    assert.equal(Buffer.from(result.data).toString(), "hello");
    assert.equal(result.mimeType, "audio/mpeg");
    assert.equal(result.durationSeconds, undefined);
    assert.equal(result.billedSeconds, undefined);
  });
}

test("music uses the last model audio block and preserves WAV", async () => {
  const result = await generateGoogleStudioMusic({ model: "lyria-4", prompt: "piano" }, {
    apiKey: "key", fetch: mocked({ steps: [
      { type: "model_output", content: [audio, { ...audio, data: "d2F2", mime_type: "audio/wav" }] },
      { type: "tool_result", content: [audio] },
    ] }),
  });
  assert.equal(Buffer.from(result.data).toString(), "wav");
  assert.equal(result.mimeType, "audio/wav");
});

test("music rejects invalid input and missing credentials before submitting", async () => {
  const deps = { apiKey: "key", fetch: (async () => { assert.fail("must not submit"); }) as typeof fetch };
  await assert.rejects(generateGoogleStudioMusic({ model: "lyria-realtime-exp", prompt: "piano" }, deps), /模型/);
  await assert.rejects(generateGoogleStudioMusic({ model: "lyria-4", prompt: " \n " }, deps), /提示詞/);
  await assert.rejects(generateGoogleStudioMusic({ model: "lyria-4", prompt: "piano" }, { ...deps, apiKey: "" }), /GOOGLE_GENERATIVE_AI_API_KEY/);
});

test("music handles provider failures, incomplete responses and invalid audio", async () => {
  const cases: Array<[unknown, number, RegExp]> = [
    [{ error: { code: "prohibited_content", message: "Blocked prompt" } }, 400, /Blocked prompt/],
    [{ status: "failed", errors: [{ code: "safety", message: "Unsafe content" }] }, 200, /Unsafe content/],
    [{ ...output(), status: "in_progress", steps: [], errors: [{ code: "safety" }] }, 200, /safety/],
    [{ status: "in_progress" }, 200, /尚未完成/],
    [{}, 200, /未回傳音訊/],
    [output({ ...audio, data: "%%%=" }), 200, /base64/],
    [output({ ...audio, data: "a" }), 200, /base64/],
    [output({ ...audio, mime_type: "text/html" }), 200, /格式/],
    [output({ ...audio, data: "A".repeat(40 * 1024 * 1024 + 4) }), 200, /30 MB/],
  ];
  for (const [body, status, error] of cases) {
    await assert.rejects(generateGoogleStudioMusic({ model: "lyria-4", prompt: "piano" }, { apiKey: "key", fetch: mocked(body, status) }), error);
  }
});

test("music rejects malformed JSON and propagates transport errors without retries", async () => {
  await assert.rejects(generateGoogleStudioMusic({ model: "lyria-4", prompt: "piano" }, {
    apiKey: "key", fetch: async () => new Response("not json", { status: 502 }),
  }), /502/);
  let calls = 0;
  await assert.rejects(generateGoogleStudioMusic({ model: "lyria-4", prompt: "piano" }, {
    apiKey: "key", fetch: async () => { calls++; throw new Error("timeout"); },
  }), /timeout/);
  assert.equal(calls, 1);
});
