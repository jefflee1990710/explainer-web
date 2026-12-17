import { canvasWebhook } from './canvas-webhook';
import type { V2Response } from "@higgsfield/client/v2";
import type { GenerationSubmitResult } from "@/service/alicloud/generate";
import { assertHiggsfieldConfigured, getHiggsfieldCredentials } from "@/service/higgsfield/client";

export const HIGGSFIELD_KLING_45_MODEL = "kling-video/v4.5-preview";
const API_ORIGIN = "https://api.higgsfield.ai";
const RATIOS = new Set(["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"]);

export type HiggsfieldCanvasVideoInput = {
  model: string;
  finalizeDraftId?: string;
  prompt?: string;
  aspectRatio?: string;
  durationSeconds?: number;
  resolution?: string;
  startImageUrl?: string;
  endImageUrl?: string;
  referenceImageUrls?: Array<string | undefined>;
  videoUrl?: string;
  audioUrl?: string;
};

export function isKlingDraftId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
}

export function hasHiggsfieldKey(): boolean {
  return Boolean(getHiggsfieldCredentials());
}

// Validate again at the provider boundary, including calls outside canvas preflight.
export function higgsfieldCanvasVideoRequest(input: HiggsfieldCanvasVideoInput) {
  if (input.model !== HIGGSFIELD_KLING_45_MODEL) throw new Error("不支援的 Higgsfield 影片模型");
  // Higgsfield uses the completed draft request UUID and rejects extra fields.
  if (input.finalizeDraftId !== undefined) {
    if (!isKlingDraftId(input.finalizeDraftId)) throw new Error('無效的 Kling 草稿識別碼');
    return { endpoint: `${input.model}/finalize-draft`, input: { draft_id: input.finalizeDraftId } };
  }
  const duration = input.durationSeconds ?? 5;
  if (!Number.isInteger(duration) || duration < 3 || duration > 45) {
    throw new Error("Kling 4.5 Preview 影片長度必須為 3–45 整數秒");
  }
  if (input.resolution !== undefined && input.resolution !== '480p' && input.resolution !== "1080p") {
    throw new Error("Kling 4.5 Preview 僅支援 480p 草稿或 1080p");
  }
  const start = input.startImageUrl?.trim();
  const end = input.endImageUrl?.trim();
  const prompt = input.prompt?.trim();
  if (end && !start) throw new Error("末幀需要同時提供首幀");
  if (input.referenceImageUrls?.some(Boolean) || input.videoUrl || input.audioUrl) {
    throw new Error("Kling 4.5 Preview 不支援參考圖片、影片或音訊");
  }
  if (!start && !prompt) throw new Error("請先輸入提示詞");
  if (prompt && prompt.length > 52000) throw new Error("提示詞不可超過 52,000 字元");
  const ratio = input.aspectRatio ?? "16:9";
  if (!start && !RATIOS.has(ratio)) throw new Error("不支援的 Kling 4.5 Preview 畫面比例");
  return {
    endpoint: `${HIGGSFIELD_KLING_45_MODEL}/${start ? "image-to-video" : "text-to-video"}`,
    input: {
      draft: input.resolution === '480p',
      duration,
      resolution: input.resolution ?? '1080p',
      ...(prompt ? { prompt } : {}),
      ...(start ? { image_url: start, ...(end ? { end_image_url: end } : {}) } : { aspect_ratio: ratio }),
    },
  };
}

export function higgsfieldCanvasStatusUrl(requestId: string): string {
  return `${API_ORIGIN}/requests/${encodeURIComponent(requestId)}/status`;
}

// The SDK documents platform.higgsfield.ai; current public docs use api.higgsfield.ai.
// Never send credentials to arbitrary persisted URLs or follow redirects.
export function assertHiggsfieldCanvasStatusUrl(raw: string): string {
  const url = new URL(raw);
  if (![API_ORIGIN, "https://platform.higgsfield.ai"].includes(url.origin)
    || url.username || url.password || url.search || url.hash
    || !/^\/requests\/[A-Za-z0-9_-]+\/status$/.test(url.pathname)) {
    throw new Error("不安全的 Higgsfield 狀態網址");
  }
  return url.toString();
}

function normalizeResponse(body: Omit<V2Response, 'status'> & { status: V2Response['status'] | 'canceled'; error?: string }, polledUrl?: string): GenerationSubmitResult {
  // The public schema also lists canceled, which the current SDK type omits.
  const status = body.status === 'canceled' ? 'failed' : body.status;
  if (!body.request_id || !["queued", "in_progress", "completed", "failed", "nsfw"].includes(status)) {
    throw new Error("Higgsfield 回傳無效的任務狀態");
  }
  const statusUrl = body.status_url ? assertHiggsfieldCanvasStatusUrl(body.status_url) : higgsfieldCanvasStatusUrl(body.request_id);
  const expectedPath = new URL(higgsfieldCanvasStatusUrl(body.request_id)).pathname;
  if (new URL(statusUrl).pathname !== expectedPath || (polledUrl && new URL(polledUrl).pathname !== expectedPath)) {
    throw new Error('Higgsfield 任務識別碼不符');
  }
  return {
    request_id: body.request_id,
    status,
    status_url: statusUrl,
    ...(body.video?.url ? { video: { url: body.video.url } } : {}),
    ...(typeof body.error === "string" ? { error: body.error } : {}),
  };
}

export async function submitHiggsfieldCanvasVideo(
  input: HiggsfieldCanvasVideoInput,
  deps = { getClient: assertHiggsfieldConfigured },
  canvasJobId?: string,
): Promise<GenerationSubmitResult> {
  const request = higgsfieldCanvasVideoRequest(input);
  const response = await deps.getClient().subscribe(request.endpoint, {
    input: request.input,
    webhook: canvasJobId ? canvasWebhook(canvasJobId) : undefined,
    withPolling: false,
  });
  return normalizeResponse(response);
}

export async function fetchHiggsfieldCanvasVideo(
  statusUrl: string,
  deps = { fetch, getCredentials: getHiggsfieldCredentials },
): Promise<GenerationSubmitResult> {
  const url = assertHiggsfieldCanvasStatusUrl(statusUrl);
  const credentials = deps.getCredentials();
  if (!credentials) throw new Error("尚未設定影片產生服務 API key");
  const response = await deps.fetch(url, {
    headers: { Authorization: `Key ${credentials}` },
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Higgsfield 狀態查詢失敗（${response.status}）`);
  return normalizeResponse(await response.json(), url);
}
