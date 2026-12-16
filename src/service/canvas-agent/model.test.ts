import assert from "node:assert/strict";
import test from "node:test";
import { generateText, tool } from "ai";
import { z } from "zod";
import { ARGOLINK_API } from "@/service/argolink/client";
import { CANVAS_AGENT_MODEL_ID, canvasAgentModel } from "@/service/canvas-agent/model";

test("canvas assistant sends Astra tools through ArgoLink Responses",  async () => {
  let url = "";
  let auth = "";
  let body: { model?: string; input?: Array<{ role?: string }>; tools?: Array<{ type: string; name: string }> } = {};
  const model = canvasAgentModel({
    apiKey: "test-key",
    fetch: async (input, init) => {
      url = String(input);
      auth = new Headers(init?.headers).get("authorization") ?? "";
      body = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          id: "resp_test", created_at: 0, model: CANVAS_AGENT_MODEL_ID,
          output: [{ id: "msg_test", type: "message", role: "assistant", status: "completed",
            content: [{ type: "output_text", text: "ok", annotations: [] }] }],
          usage: { input_tokens: 3, output_tokens: 1 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    },
  });
  const result = await generateText({ model, system: "Be brief.", prompt: "hi",
    tools: { get_canvas: tool({ description: "Read canvas", inputSchema: z.object({}) }) },
  });
  assert.equal(result.text, "ok");
  assert.equal(url, `${ARGOLINK_API}/v1/responses`);
  assert.equal(body.model, "gpt-6.3-astra");
  assert.ok(body.tools?.some(t => t.type === "function" && t.name === "get_canvas"));
  assert.equal(auth, "Bearer test-key");
  assert.equal(body.model, CANVAS_AGENT_MODEL_ID);
  assert.equal(model.modelId, CANVAS_AGENT_MODEL_ID);
  assert.equal(model.provider, "argolink.responses");
  const system = body.input?.find((message) => message.role === "developer");
  assert.equal(system?.role, "developer");
});

test("explicit empty upstream SSE failure becomes retryable while Astra stays selected", async () => {
  const model = canvasAgentModel({apiKey: 'test-key', fetch: async () =>
    new Response(' \nevent: response.failed\ndata: ' + JSON.stringify({type: 'response.failed', response: {
      output: [], error: {code: 'upstream_error', message: 'The service is temporarily unavailable. Retry later.'},
    }}) + '\n\n', {headers: {'content-type': 'application/json; charset=utf-8'}}),
  });
  await assert.rejects(generateText({model, prompt: 'hi', maxRetries: 0}),
    (error: unknown) => {
      assert.ok(error && typeof error === 'object' && 'statusCode' in error && 'isRetryable' in error);
      assert.equal(error.statusCode, 503);
      assert.equal(error.isRetryable, true);
      return true;
    });
  assert.equal(model.modelId, 'gpt-6.3-astra');
});

test("canvas assistant requires ARGOLINK_API_KEY", () => {
  const prev = process.env.ARGOLINK_API_KEY;
  delete process.env.ARGOLINK_API_KEY;
  try {
    assert.throws(() => canvasAgentModel(), /ARGOLINK_API_KEY/);
  } finally {
    if (prev === undefined) delete process.env.ARGOLINK_API_KEY;
    else process.env.ARGOLINK_API_KEY = prev;
  }
});
