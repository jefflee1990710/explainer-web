// Routes legacy Seed model ids to ArgoLink while existing saved graphs keep their ids.
import type { GenerationSubmitResult } from "@/service/alicloud/generate";
import { providerErrorMessage } from "@/service/generation/provider-error";
import { ARGOLINK_API, argolinkApiKey, parseArgolinkVideoStatus } from "@/service/argolink/client";

import { argolinkSeedModel, seedVideoCapabilities, SEED_IMAGE_MODELS, SEED_IMAGE_ASPECTS, SEED_VIDEO_ASPECTS } from "./seed-capabilities";
export { argolinkSeedModel } from "./seed-capabilities";

export function isArgolinkMediaStatusUrl(url?: string): boolean {
  return Boolean(url && /^https:\/\/argolink\.io\/v1\/videos\/[^/?]+$/.test(url));
}

// Preserve HTTP evidence; callers must not infer safe retry from an error message alone.
export class ArgolinkMediaHttpError extends Error {
  constructor(readonly status: number, readonly payload: unknown, readonly operation: "submit" | "poll") {
    super(providerErrorMessage(payload) || `ArgoLink 請求失敗（${status}）`);
    this.name = "ArgolinkMediaHttpError";
  }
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
  // Keep plain-text gateway errors too; a malformed success remains ambiguous, never retryable.
  const text = await response.text();
  let payload: Record<string, unknown>;
  try { payload = JSON.parse(text) as Record<string, unknown>; }
  catch { payload = { error: text }; }
  if (!response.ok) throw new ArgolinkMediaHttpError(response.status, payload, body ? "submit" : "poll");
  return payload;
}

export async function submitArgolinkSeedImage(input: {
  model: string; prompt: string; aspectRatio: string; resolution?: string;
  referenceImageUrls?: Array<string | undefined>;
}, fetchFn: typeof fetch = fetch): Promise<GenerationSubmitResult> {
  const model = argolinkSeedModel(input.model);
  if (!model || !SEED_IMAGE_MODELS.includes(model)) throw new Error(`ArgoLink 未提供圖片模型 ${input.model}，請選擇 Seedream 5.0 Pro、Flash 或 5.5`);
  if (!SEED_IMAGE_ASPECTS.includes(input.aspectRatio)) throw new Error("Seedream 不支援此圖片比例");
  // Saved 4K graphs use the highest supported tier, matching the visible resolution picker.
  const resolution = input.resolution?.toLowerCase() === "1k" ? "1k" : "2k";
  const refs = [...new Set((input.referenceImageUrls ?? []).map(url => url?.trim()).filter((url): url is string => Boolean(url)))];
  // Fail explicitly rather than silently dropping identity/outfit references.
  if (refs.length > 8) throw new Error("ArgoLink Seedream 最多支援 8 張參考圖");
  const body = await request(`${ARGOLINK_API}/v1/images/${refs.length ? "edits" : "generations"}`, {
    model, prompt: input.prompt, aspect_ratio: input.aspectRatio,
    resolution, n: 1, response_format: "url",
    ...(refs.length ? { images: refs.map(image_url => ({ image_url })) } : {}),
  }, fetchFn);
  const image = (body.data as Array<{ url?: string; b64_json?: string }> | undefined)?.[0];
  const mime = model === "seedream-5.5" ? "image/png" : "image/jpeg";
  const url = image?.url || (image?.b64_json ? `data:${mime};base64,${image.b64_json}` : undefined);
  if (!url) throw new Error(providerErrorMessage(body) || "ArgoLink 未回傳圖片");
  return { request_id: typeof body.id === "string" ? body.id : crypto.randomUUID(), status: "completed", images: [{ url }] };
}

// ArgoLink documents both native fields and OpenRouter aliases. Validate either spelling.
export function argolinkSeedVideoBody(body: Record<string, unknown>): Record<string, unknown> {
  const model = argolinkSeedModel(String(body.model));
  const caps = seedVideoCapabilities(String(body.model));
  if (!model || !caps) throw new Error(`ArgoLink 未提供影片模型 ${String(body.model)}`);
  const { callback_url: _callback, ...input } = body;
  void _callback;
  const frames = (body.frame_images ?? []) as Array<{ frame_type?: string }>;
  const refs = (body.input_references ?? []) as Array<{ type?: string }>;
  const hasStart = Boolean(body.start_image || body.image_url || frames.some(frame => frame.frame_type === "first_frame"));
  const hasEnd = Boolean(body.end_image || frames.some(frame => frame.frame_type === "last_frame"));
  const images = refs.filter(ref => ref.type === "image_url").length + arrayLength(body.reference_images) + arrayLength(body.image_urls);
  const videos = refs.filter(ref => ref.type === "video_url").length + arrayLength(body.reference_videos) + arrayLength(body.video_urls);
  const audios = refs.filter(ref => ref.type === "audio_url").length + arrayLength(body.reference_audios) + arrayLength(body.audio_urls);
  if (hasEnd && !hasStart) throw new Error("Seedance 結束圖需要同時連接起始圖");
  if ((hasStart || hasEnd) && images + videos + audios > 0) {
    throw new Error("Seedance 首尾幀不能與參考圖片、影片或音訊同時使用，請選擇其中一種輸入模式");
  }
  if (images > caps.images || videos > caps.videos || audios > caps.audios || images + videos + audios > caps.total) {
    throw new Error(`${model} 參考素材上限為圖片 ${caps.images}、影片 ${caps.videos}、音訊 ${caps.audios}，合共 ${caps.total} 個`);
  }
  if (!caps.audioOnly && audios > 0 && images + videos === 0) throw new Error("Seedance 2.0 音訊參考需要至少一張圖片或一段影片");
  const resolution = String(body.resolution ?? "720p").toLowerCase();
  if (!caps.resolutions.includes(resolution)) throw new Error(`${model} 不支援 ${resolution}，可用 ${caps.resolutions.join(" / ")}`);
  const duration = Number(body.duration ?? body.seconds ?? 5);
  if (!Number.isInteger(duration) || duration < 4 || duration > caps.maxSeconds) throw new Error(`${model} 時長需要為 4–${caps.maxSeconds} 整數秒`);
  const aspectRatio = String(body.aspect_ratio ?? body.ratio ?? (hasStart ? "adaptive" : "16:9"));
  if (!(hasStart && aspectRatio === "adaptive") && !SEED_VIDEO_ASPECTS.includes(aspectRatio)) throw new Error("Seedance 不支援此影片比例");
  if (body.n !== undefined && body.n !== 1) throw new Error("Seedance 每次只能生成一段影片");
  if (body.seed !== undefined || body.watermark === true) throw new Error("Seedance 不支援 seed 或 watermark");
  return {
    ...input, model, resolution,
    // 2.5 frame mode rejects any fixed ratio, including ratios inferred by size.
    ...(hasStart && caps.adaptiveFramesOnly ? { aspect_ratio: "adaptive", ratio: undefined, size: undefined } : {}),
  };
}

function arrayLength(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

export async function submitArgolinkSeedVideo(body: Record<string, unknown>, fetchFn: typeof fetch = fetch): Promise<GenerationSubmitResult> {
  const payload = await request(`${ARGOLINK_API}/v1/videos/generations`, argolinkSeedVideoBody(body), fetchFn);
  const id = typeof payload.request_id === "string" ? payload.request_id : "";
  if (!id) throw new Error("ArgoLink 未回傳 request_id");
  return { request_id: id, status_url: `${ARGOLINK_API}/v1/videos/${encodeURIComponent(id)}`, status: "queued" };
}

export async function fetchArgolinkSeedStatus(url: string, fetchFn: typeof fetch = fetch): Promise<GenerationSubmitResult> {
  if (!isArgolinkMediaStatusUrl(url)) throw new Error("無效的 ArgoLink 狀態網址");
  return parseArgolinkVideoStatus(await request(url, undefined, fetchFn), url);
}
