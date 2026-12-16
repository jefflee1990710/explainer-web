import { providerErrorMessage } from "@/service/generation/provider-error";

const INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const MODELS = new Set(["lyria-4", "lyria-3.5", "lyria-3-clip-preview"]);
const MAX_AUDIO_BYTES = 30 * 1024 * 1024;

type AudioResult = {
  data: Uint8Array;
  mimeType: string;
  durationSeconds?: number;
  billedSeconds?: number;
};

type Dependencies = { fetch?: typeof fetch; apiKey?: string };

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

// Text-only, synchronous Interactions request; never retry a potentially paid generation.
export async function generateGoogleStudioMusic(
  input: { model: string; prompt: string },
  deps?: Dependencies,
): Promise<AudioResult> {
  const model = input.model.trim();
  if (!MODELS.has(model)) throw new Error("Google AI Studio 不支援這個音樂模型");
  if (typeof input.prompt !== "string" || !input.prompt.trim()) {
    throw new Error("Google AI Studio 音樂需要提示詞");
  }
  const key = (deps?.apiKey ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? "").trim();
  if (!key) throw new Error("尚未設定 GOOGLE_GENERATIVE_AI_API_KEY");
  const response = await (deps?.fetch ?? fetch)(INTERACTIONS_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": key,
      "Api-Revision": "2026-05-20",
    },
    body: JSON.stringify({ model, input: input.prompt }),
    signal: AbortSignal.timeout(300_000),
    redirect: "error",
  });
  const body = record(await response.json().catch(() => ({})));
  const errors = Array.isArray(body.errors) ? body.errors : [];
  const error = providerErrorMessage(body) || providerErrorMessage(errors);
  if (!response.ok || body.status === "failed" || body.status === "cancelled" || errors.length || body.error) {
    throw new Error(error || `Google AI Studio 音樂產生失敗（${response.status}）`);
  }
  if (body.status && body.status !== "completed") {
    throw new Error("Google AI Studio 音樂尚未完成");
  }

  // Match the SDK output_audio convenience property: use the last model audio block.
  let audio: Record<string, unknown> | undefined;
  for (const step of Array.isArray(body.steps) ? body.steps : []) {
    const output = record(step);
    if (output.type !== "model_output") continue;
    for (const content of Array.isArray(output.content) ? output.content : []) {
      const part = record(content);
      if (part.type === "audio") audio = part;
    }
  }
  if (typeof audio?.data !== "string" || !audio.data) {
    throw new Error(error || "Google AI Studio 未回傳音訊");
  }
  const mimeType = audio.mime_type == null ? "audio/mpeg" : audio.mime_type;
  if (mimeType !== "audio/mpeg" && mimeType !== "audio/wav") {
    throw new Error("Google AI Studio 回傳不支援的音訊格式");
  }
  const encoded = audio.data;
  if (encoded.length > Math.ceil(MAX_AUDIO_BYTES / 3) * 4) {
    throw new Error("Google AI Studio 音訊超過 30 MB");
  }
  if (encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) {
    throw new Error("Google AI Studio 音訊 base64 無效");
  }
  const data = Buffer.from(encoded, "base64");
  if (!data.length || data.byteLength > MAX_AUDIO_BYTES) throw new Error("Google AI Studio 音訊大小無效");
  return { data, mimeType };
}
