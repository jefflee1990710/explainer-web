// Canvas assistant only. Chat completions on ArgoLink, not the OpenAI Responses API.
// gpt-6.1-sol is a reasoning model, so the SDK sends the system prompt as role "developer".

import { createOpenAI } from "@ai-sdk/openai";
import { ARGOLINK_API, argolinkApiKey } from "@/service/argolink/client";

export const CANVAS_AGENT_MODEL_ID = "gpt-6.1-sol";

type CanvasAgentModelDeps = {
  fetch?: typeof fetch;
  apiKey?: string;
};

export function canvasAgentModel(deps?: CanvasAgentModelDeps) {
  const apiKey = (deps?.apiKey ?? argolinkApiKey()).trim();
  if (!apiKey) throw new Error("尚未設定 ARGOLINK_API_KEY，無法使用 ArgoLink 模型");
  return createOpenAI({
    name: "argolink",
    baseURL: `${ARGOLINK_API}/v1`,
    apiKey,
    ...(deps?.fetch ? { fetch: deps.fetch } : {}),
  }).chat(CANVAS_AGENT_MODEL_ID);
}
