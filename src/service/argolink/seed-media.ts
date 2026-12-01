// Routes legacy Seed model ids to ArgoLink while existing saved graphs keep their ids.
import type { GenerationSubmitResult } from "@/service/alicloud/generate";
import { providerErrorMessage } from "@/service/generation/provider-error";
import { ARGOLINK_API, argolinkApiKey, parseArgolinkVideoStatus } from "@/service/argolink/client";

export function argolinkSeedModel(model: string): string | undefined {
  const slug = model.replace(/^(?:bytedance-seed|bytedance)\//, "");
  if (!/^seed(?:ream|ance)-/.test(slug)) return undefined;
  return slug.replace(/^seedream-(\d+)-(\d+)-/, "seedream-$1.$2-");
}

export function isArgolinkMediaStatusUrl(url?: string): boolean {
  return Boolean(url && /^https:\/\/argolink\.io\/v1\/videos\/[^/?]+$/.test(url));
}

async function request(url: string, body: Record<string, unknown> | undefined, fetchFn: typeof fetch) {
  const key = argolinkApiKey();
  if (!key) throw new Error("尚未設定 ARGOLINK_API_KEY");
  const response = await fetchFn(url, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(body && url.includes("/images/") ? 600_000 : 120_000),
  });
  const payload = await response.json() as Record<string, unknown>;
  if (!response.ok) throw new Error(providerErrorMessage(payload) || `ArgoLink 請求失敗（${response.status}）`);
  return payload;
}

export async function submitArgolinkSeedImage(input: {
  model: string; prompt: string; aspectRatio: string; resolution?: string;
  referenceImageUrls?: Array<string | undefined>;
}, fetchFn: typeof fetch = fetch): Promise<GenerationSubmitResult> {
  const refs = [...new Set((input.referenceImageUrls ?? []).map(url => url?.trim()).filter((url): url is string => Boolean(url)))];
  // Fail explicitly rather than silently dropping identity/outfit references.
  if (refs.length > 8) throw new Error("ArgoLink Seedream 最多支援 8 張參考圖");
  const body = await request(`${ARGOLINK_API}/v1/images/${refs.length ? "edits" : "generations"}`, {
    model: argolinkSeedModel(input.model), prompt: input.prompt, aspect_ratio: input.aspectRatio,
    resolution: input.resolution === "1k" ? "1k" : "2k", n: 1, response_format: "url",
    ...(refs.length ? { images: refs.map(image_url => ({ image_url })) } : {}),
  }, fetchFn);
  const image = (body.data as Array<{ url?: string; b64_json?: string }> | undefined)?.[0];
  const url = image?.url || (image?.b64_json ? `data:image/jpeg;base64,${image.b64_json}` : undefined);
  if (!url) throw new Error(providerErrorMessage(body) || "ArgoLink 未回傳圖片");
  return { request_id: typeof body.id === "string" ? body.id : crypto.randomUUID(), status: "completed", images: [{ url }] };
}

export async function submitArgolinkSeedVideo(body: Record<string, unknown>, fetchFn: typeof fetch = fetch): Promise<GenerationSubmitResult> {
  // ArgoLink accepts OpenRouter frame_images and input_references aliases.
  const { callback_url: _callback, ...input } = body;
  void _callback;
  const model = argolinkSeedModel(String(body.model));
  const payload = await request(`${ARGOLINK_API}/v1/videos/generations`, {
    ...input, model, resolution: String(body.resolution ?? "720p").toLowerCase(),
  }, fetchFn);
  const id = typeof payload.request_id === "string" ? payload.request_id : "";
  if (!id) throw new Error("ArgoLink 未回傳 request_id");
  return { request_id: id, status_url: `${ARGOLINK_API}/v1/videos/${encodeURIComponent(id)}`, status: "queued" };
}

export async function fetchArgolinkSeedStatus(url: string, fetchFn: typeof fetch = fetch): Promise<GenerationSubmitResult> {
  if (!isArgolinkMediaStatusUrl(url)) throw new Error("無效的 ArgoLink 狀態網址");
  return parseArgolinkVideoStatus(await request(url, undefined, fetchFn), url);
}
