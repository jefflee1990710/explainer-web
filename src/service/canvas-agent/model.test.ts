import assert from "node:assert/strict";
import test from "node:test";
import { generateText } from "ai";
import { ARGOLINK_CHAT_COMPLETIONS_URL } from "@/service/argolink/chat";
import { CANVAS_AGENT_MODEL_ID, canvasAgentModel } from "@/service/canvas-agent/model";

test("canvas assistant calls ArgoLink GPT-6.1 Sol chat completions", async () => {
  let url = "";
  let auth = "";
  let body: { model?: string; messages?: Array<{ role?: string; content?: unknown }> } = {};
  const model = canvasAgentModel({
    apiKey: "test-key",
    fetch: async (input, init) => {
      url = String(input);
      auth = new Headers(init?.headers).get("authorization") ?? "";
      body = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 3, completion_tokens: 1 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    },
  });
  const result = await generateText({ model, system: "Be brief.", prompt: "hi" });
  assert.equal(result.text, "ok");
  assert.equal(url, ARGOLINK_CHAT_COMPLETIONS_URL);
  assert.equal(auth, "Bearer test-key");
  assert.equal(body.model, CANVAS_AGENT_MODEL_ID);
  assert.equal(model.modelId, CANVAS_AGENT_MODEL_ID);
  assert.equal(model.provider, "argolink.chat");
  const system = body.messages?.find((message) => message.content === "Be brief.");
  assert.equal(system?.role, "developer");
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
