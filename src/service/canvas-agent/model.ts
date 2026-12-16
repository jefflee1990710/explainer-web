// Astra requires Responses API for the assistant's function tools.

import { createOpenAI } from "@ai-sdk/openai";
import { ARGOLINK_API, argolinkApiKey } from "@/service/argolink/client";

export const CANVAS_AGENT_MODEL_ID = "gpt-6.3-astra";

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
    fetch: async (input, init) => {
      const response = await (deps?.fetch ?? fetch)(input, init);
      // ArgoLink sometimes labels a terminal SSE failure as a successful JSON response.
      if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
        const text = await response.clone().text();
        if (/^\s*event: response\.failed\s*\r?\n/.test(text)) {
          const data = text.split('\n').find(line => line.startsWith('data: '));
          if (data) {
            try {
              const event = JSON.parse(data.slice(6));
              if (event.type === 'response.failed' && event.response?.error?.code === 'upstream_error' && Array.isArray(event.response.output) && event.response.output.length === 0) {
                return Response.json({error: {message: 'Assistant provider temporarily unavailable', type: 'upstream_error'}}, {status: 503});
              }
            } catch { /* Preserve unrecognized responses for SDK validation. */ }
          }
        }
      }
      return response;
    },
  }).responses(CANVAS_AGENT_MODEL_ID);
}
