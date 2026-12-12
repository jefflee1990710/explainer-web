// ArgoLink chat completions (ARGOLINK_API_KEY only). Text models on the canvas call this.
// POST https://argolink.io/v1/chat/completions — OpenAI message shape.

import { argolinkApiKey } from "@/service/argolink/client";
import { providerErrorMessage } from "@/service/generation/provider-error";

export const ARGOLINK_CHAT_COMPLETIONS_URL = "https://argolink.io/v1/chat/completions";

export type ArgolinkChatUsage = {
  inputTokens: number;
  outputTokens: number;
};

export type ArgolinkChatResult = {
  text: string;
  usage: ArgolinkChatUsage;
};

type ArgolinkChatDeps = {
  fetch?: typeof fetch;
  apiKey?: string;
};

// Sends one user prompt. The key stays in the Authorization header and is never written into errors.
export async function argolinkChatCompletion(
  input: { model: string; prompt: string; images?: string[] },
  deps?: ArgolinkChatDeps,
): Promise<ArgolinkChatResult> {
  const apiKey = (deps?.apiKey ?? argolinkApiKey()).trim();
  if (!apiKey) throw new Error("尚未設定 ARGOLINK_API_KEY，無法使用 ArgoLink 模型");
  const fetchFn = deps?.fetch ?? fetch;
  const images = input.images ?? [];
  // Claude's converted chat route drops image links; its native route accepts URLs.
  const nativeClaude = images.length > 0 && input.model.startsWith("claude-");
  const content = images.length === 0 ? input.prompt : [
    { type: "text", text: input.prompt },
    ...images.map((url) => nativeClaude
      ? { type: "image", source: { type: "url", url } }
      : { type: "image_url", image_url: { url } }),
  ];
  const response = await fetchFn(nativeClaude ? "https://argolink.io/v1/messages" : ARGOLINK_CHAT_COMPLETIONS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...(nativeClaude ? { "anthropic-version": "2023-06-01" } : {}),
    },
    body: JSON.stringify({
      model: input.model,
      messages: [{ role: "user", content }],
      ...(nativeClaude ? { max_tokens: 8192 } : {}),
    }),
  });
  const raw = await response.text();
  if (!response.ok) throw new Error(argolinkChatError(response.status, raw, apiKey));
  if (nativeClaude) {
    const body = JSON.parse(raw) as { content?: unknown; usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number } };
    const text = readContent(body.content).trim();
    const input = finiteCount(body.usage?.input_tokens);
    const output = finiteCount(body.usage?.output_tokens);
    if (!text) throw new Error("文字模型沒有回傳內容");
    if (input === undefined || output === undefined) throw new Error("文字模型沒有回傳 token 用量");
    return { text, usage: { inputTokens: input + (body.usage?.cache_read_input_tokens ?? 0) + (body.usage?.cache_creation_input_tokens ?? 0), outputTokens: output } };
  }
  return parseArgolinkChat(raw);
}

function argolinkChatError(status: number, raw: string, apiKey: string): string {
  let detail = "";
  try {
    detail = providerErrorMessage(JSON.parse(raw)) || "";
  } catch {
    detail = "";
  }
  const safe = detail.replaceAll(apiKey, "").trim().slice(0, 180);
  return safe ? `ArgoLink 聊天失敗（${status}）：${safe}` : `ArgoLink 聊天失敗（${status}）`;
}

function finiteCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function readContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string") {
        return (part as { text: string }).text;
      }
      return "";
    })
    .join("");
}

// Reads the assistant text plus prompt_tokens / completion_tokens. Reasoning tokens count as output.
export function parseArgolinkChat(raw: string): ArgolinkChatResult {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new Error("ArgoLink 聊天回應不是 JSON");
  }
  if (!body || typeof body !== "object") throw new Error("ArgoLink 聊天回應不是 JSON");
  const record = body as {
    choices?: Array<{ message?: { content?: unknown } }>;
    usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
  };
  const text = readContent(record.choices?.[0]?.message?.content).trim();
  if (!text) throw new Error("文字模型沒有回傳內容");
  const inputTokens = finiteCount(record.usage?.prompt_tokens);
  const outputTokens = finiteCount(record.usage?.completion_tokens);
  if (inputTokens === undefined || outputTokens === undefined) {
    throw new Error("文字模型沒有回傳 token 用量");
  }
  return { text, usage: { inputTokens, outputTokens } };
}
