// One chat completion for a canvas text-model node.
// Gemini uses the Google AI Studio client already wired for director chat (`canvasChatModel`).
// Claude and GPT use ArgoLink chat completions (`ARGOLINK_API_KEY` only).

import { generateText, type LanguageModel, type ModelMessage, type UserContent } from "ai";
import { argolinkChatCompletion } from "@/service/argolink/chat";
import { isArgolinkCanvasTextModel } from "@/service/canvas/catalog/text-token-price";
import { TEXT_STATIC_MODELS } from "@/service/canvas/catalog/text-models";
import { canvasChatModel } from "@/service/director/model";

export type CanvasTextUsage = {
  inputTokens: number;
  outputTokens: number;
};

export type CanvasTextResult = {
  text: string;
  usage: CanvasTextUsage;
};

export type CanvasTextRequest = {
  model: string;
  prompt: string;
  refImages?: string[];
  video?: string;
  refAudio?: string;
};

type TokenUsageFields = {
  inputTokens?: number;
  outputTokens?: number;
  promptTokens?: number;
  completionTokens?: number;
};

export type CanvasTextDeps = {
  generateText?: (args: {
    model: LanguageModel;
    prompt?: string;
    messages?: ModelMessage[];
  }) => Promise<{ text: string; usage?: TokenUsageFields }>;
  modelFor?: (modelId: string) => LanguageModel;
  fetch?: typeof fetch;
  apiKey?: string;
};

// Reads the token counts a chat client reported. Missing counts are an error, not a free run.
export function readTokenUsage(usage: TokenUsageFields | undefined): CanvasTextUsage {
  const input = usage?.inputTokens ?? usage?.promptTokens;
  const output = usage?.outputTokens ?? usage?.completionTokens;
  if (typeof input !== "number" || typeof output !== "number" || !Number.isFinite(input) || !Number.isFinite(output)) {
    throw new Error("文字模型沒有回傳 token 用量");
  }
  return { inputTokens: input, outputTokens: output };
}

// Returns the model's text and the tokens to bill. An empty prompt or an empty reply is an error.
export async function generateCanvasText(
  input: CanvasTextRequest,
  deps?: CanvasTextDeps,
): Promise<CanvasTextResult> {
  const prompt = input.prompt.trim();
  if (!prompt) throw new Error("請先輸入提示詞");
  const spec = TEXT_STATIC_MODELS.find((model) => model.providerModelId === input.model);
  for (const [present, type] of [[input.refImages?.length, "image"], [input.video, "video"], [input.refAudio, "audio"]] as const) {
    if (present && !spec?.inputs.some((port) => port.type === type)) throw new Error(`此文字模型不支援 ${type} 輸入`);
  }
  if ((input.refImages?.length ?? 0) > 8) throw new Error("最多支援 8 張參考圖片");
  if (isArgolinkCanvasTextModel(input.model)) {
    if (input.video || input.refAudio) throw new Error("此文字模型不支援影片或音訊輸入");
    return argolinkChatCompletion({ model: input.model, prompt, images: input.refImages }, deps);
  }
  const run = deps?.generateText ?? ((args) => args.messages
    ? generateText({ model: args.model, messages: args.messages })
    : generateText({ model: args.model, prompt: args.prompt ?? "" }));
  const modelFor = deps?.modelFor ?? canvasChatModel;
  const content: UserContent = [{ type: "text", text: prompt }];
  for (const image of input.refImages ?? []) content.push({ type: "image", image: new URL(image) });
  // The response MIME type supports uploaded files whose Blob URLs have no extension.
  for (const [url, kind] of [[input.video, "video"], [input.refAudio, "audio"]] as const) {
    if (!url) continue;
    const response = await (deps?.fetch ?? fetch)(url, { method: "HEAD", signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`無法讀取${kind === "video" ? "影片" : "音訊"}輸入（${response.status}）`);
    const mediaType = response.headers.get("content-type")?.split(";")[0]?.trim();
    if (!mediaType?.startsWith(`${kind}/`)) throw new Error("輸入媒體格式不符");
    content.push({ type: "file", data: new URL(url), mediaType });
  }
  const { text, usage } = await run({ model: modelFor(input.model), ...(content.length > 1 ? { messages: [{ role: "user", content }] } : { prompt }) });
  const trimmed = text.trim();
  if (!trimmed) throw new Error("文字模型沒有回傳內容");
  return { text: trimmed, usage: readTokenUsage(usage) };
}
