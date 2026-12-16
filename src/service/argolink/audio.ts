import { providerErrorMessage } from "@/service/generation/provider-error";

const AUDIO_URL = "https://argolink.io/api/v3/tts/create";
const MAX_AUDIO_BYTES = 30 * 1024 * 1024;

type AudioResult = {
  data: Uint8Array;
  mimeType: string;
  durationSeconds?: number;
  billedSeconds?: number;
};

type Dependencies = { fetch?: typeof fetch; apiKey?: string };

// Enforce the byte limit even when Content-Length is absent or inaccurate.
async function boundedBytes(response: Response, limit: number): Promise<Buffer> {
  if (Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel();
    throw new Error("ArgoLink 音訊回應過大");
  }
  if (!response.body) throw new Error("ArgoLink 未回傳音訊內容");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Error("ArgoLink 音訊回應過大");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size);
}

function decodeAudio(encoded: string): Buffer {
  if (encoded.length > Math.ceil(MAX_AUDIO_BYTES / 3) * 4) throw new Error("ArgoLink 音訊超過 30 MB");
  if (!encoded || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) {
    throw new Error("ArgoLink 音訊 base64 無效");
  }
  const data = Buffer.from(encoded, "base64");
  if (!data.length || data.byteLength > MAX_AUDIO_BYTES) throw new Error("ArgoLink 音訊大小無效");
  return data;
}

// Text-only Seed Audio. original_duration is the authoritative billing duration.
export async function generateArgolinkAudio(
  input: { model: string; prompt: string },
  deps?: Dependencies,
): Promise<AudioResult> {
  if (input.model.trim() !== "seed-audio-1.0") throw new Error("ArgoLink 不支援這個音訊模型");
  if (typeof input.prompt !== "string" || !input.prompt.trim() || input.prompt.length > 3000) {
    throw new Error("Seed Audio 提示詞需要 1–3000 字元");
  }
  const key = (deps?.apiKey ?? process.env.ARGOLINK_API_KEY ?? "").trim();
  if (!key) throw new Error("尚未設定 ARGOLINK_API_KEY");
  const fetchFn = deps?.fetch ?? fetch;
  const response = await fetchFn(AUDIO_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "seed-audio-1.0", text_prompt: input.prompt, audio_config: { format: "mp3" } }),
    signal: AbortSignal.timeout(600_000),
    redirect: "error",
  });
  // Base64 adds one third overhead; permit a small metadata envelope around 30 MB audio.
  const bytes = await boundedBytes(response, Math.ceil(MAX_AUDIO_BYTES / 3) * 4 + 64 * 1024);
  let payload: unknown;
  try { payload = JSON.parse(bytes.toString("utf8")); } catch {
    throw new Error(`ArgoLink 音訊回應無效（${response.status}）`);
  }
  const body = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  if (!response.ok || body.error || body.status === "failed") {
    throw new Error(providerErrorMessage(body) || `ArgoLink 音訊產生失敗（${response.status}）`);
  }
  const originalDuration = body.original_duration;
  if (typeof originalDuration !== "number" || !Number.isFinite(originalDuration) || originalDuration <= 0 || originalDuration > 120) {
    throw new Error("ArgoLink original_duration 必須大於 0 且不超過 120 秒");
  }
  let data: Buffer;
  if (body.audio != null && body.audio !== "") {
    if (typeof body.audio !== "string") throw new Error("ArgoLink 音訊 base64 無效");
    data = decodeAudio(body.audio);
  } else {
    let url: URL;
    try { url = new URL(typeof body.url === "string" ? body.url : ""); } catch {
      throw new Error("ArgoLink 未回傳音訊或有效下載網址");
    }
    // No credentials, arbitrary CDN hosts, custom ports, or redirect-based SSRF.
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        (url.hostname !== "argolink.io" && !url.hostname.endsWith(".argolink.io"))) {
      throw new Error("ArgoLink 音訊下載網址不允許");
    }
    const download = await fetchFn(url.href, { signal: AbortSignal.timeout(120_000), redirect: "error" });
    if (!download.ok) throw new Error(`ArgoLink 音訊下載失敗（${download.status}）`);
    const mime = download.headers.get("content-type")?.split(";")[0].trim();
    if (mime && mime !== "audio/mpeg" && mime !== "audio/mp3" && mime !== "application/octet-stream") {
      await download.body?.cancel();
      throw new Error("ArgoLink 音訊下載格式無效");
    }
    data = await boundedBytes(download, MAX_AUDIO_BYTES);
    if (!data.length) throw new Error("ArgoLink 音訊內容為空");
  }
  const duration = body.duration;
  if (duration !== undefined && (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0 || duration > 120)) {
    throw new Error("ArgoLink duration 必須大於 0 且不超過 120 秒");
  }
  return {
    data,
    mimeType: "audio/mpeg",
    durationSeconds: typeof duration === "number" ? duration : originalDuration,
    billedSeconds: Math.ceil(originalDuration),
  };
}
