import { argolinkSeedModel, isArgolinkMediaStatusUrl } from "@/service/argolink/seed-media";
import { getAppUrl, isPublicHttpUrl } from "@/util/app-url";
import { isAlicloudStatusUrl } from "@/service/alicloud/dashscope";
import { fetchAlicloudStatus, submitAlicloudImage } from "@/service/alicloud/generate";
import { fetchMinimaxVideoStatus, isMinimaxVideoStatusUrl } from "@/service/minimax/talking-head-reference";
import {
  fetchComfyPromptStatus,
  isComfyPromptStatusUrl,
} from "@/service/comfy/openjutsu-client";
import { formatCameraFirstVideoPrompt } from "@/service/director/camera-first-prompt";
import { isDiagramExplainerSkill } from "@/service/director/explainer-family";
import {
  fetchOpenRouterStatus,
  isOpenRouterStatusUrl,
  OPENROUTER_HAILUO_3_VIDEO_MODEL,
  OPENROUTER_HEYGEN_AVATAR_IV_VIDEO_MODEL,
  OPENROUTER_WAN_3_VIDEO_MODEL,
  submitOpenRouterClipVideo,
  submitOpenRouterImage,
} from "@/service/openrouter/generate";
import { isRealisticStyle } from "@/service/style/realistic-light";
import { clipVideoProvider } from "@/service/generation/video-backend";
import {
  googleStudioImageModel,
  submitGoogleStudioImage,
} from "@/service/google/studio-image";
import {
  IDEOGRAM_PROMPT_MAX,
  NANO_BANANA_2_1_IMAGE_MODEL,
  SEEDREAM_5_PRO_IMAGE_MODEL,
  imageModelForSubmit,
  resolveImageRoute,
} from "@/service/generation/image-backend";
import {
  assertHiggsfieldConfigured,
  mediaUrlFromResponse,
} from "@/service/higgsfield/client";
import { referenceUrlsForModel } from "@/service/higgsfield/reference-sheet";
import {
  SEEDANCE_2_VIDEO_MODEL,
  clipVideoModel,
  h3ClipVideoInput,
  seedanceClipVideoInput,
} from "@/service/higgsfield/clip-keyframes";
import type { AspectRatio, SceneTextLanguage, VideoQualityTier, VoLanguage } from "@/model/project";

/** Stored on skills / jobs; `/edit` is chosen automatically when references are present. */
export const QWEN_IMAGE_MODEL = "alibaba/qwen-image-3/text-to-image";
export const QWEN_IMAGE_EDIT_MODEL = "alibaba/qwen-image-3/edit";

function isQwenImage3(model: string) {
  return /qwen-image-3/i.test(model);
}

function isMarketingStudio(model: string) {
  return model.startsWith("marketing-studio/image");
}

function isIdeogram(model: string) {
  return model.startsWith("ideogram/");
}

function isGrokImage(model: string) {
  return model.startsWith("xai/grok-imagine");
}

function webhookOptions() {
  const secret = process.env.HF_WEBHOOK_SECRET;
  if (!secret) return undefined;
  const url = `${getAppUrl()}/api/webhooks/higgsfield`;
  // Local / private APP_URL is rejected by Higgsfield; poller covers those jobs.
  if (!isPublicHttpUrl(url)) return undefined;
  return { url, secret };
}

function imageRefs(urls: Array<string | undefined>) {
  const clean = urls.filter((url): url is string => Boolean(url));
  return clean.length
    ? {
        image_references: clean.map((url) => ({
          type: "image_url" as const,
          image_url: url,
        })),
      }
    : {};
}

// OpenAI GPT Image on Higgsfield only accepts 1:1 / 3:2 / 2:3.
// Map the project ratio to the closest supported frame; video keeps the true ratio.
function imageAspectRatio(model: string, ratio: AspectRatio | "2:3"): string {
  if (ratio === "2:3") return "2:3";
  if (!/gpt-image/i.test(model)) return ratio;
  if (ratio === "16:9") return "3:2";
  if (ratio === "9:16") return "2:3";
  return "1:1";
}

// Text-to-image (GPT Image 1.5 etc.). Used for the character still and
// every storyboard frame; optional references keep the character locked.
//
// Higgsfield's `openai/gpt-image-*` endpoint is text-only and silently drops
// unknown fields, so references must go to `<model>/edit`, whose schema is
// `prompt` + `image_urls: string[]` + `aspect_ratio` + `quality` (no `resolution`).
export async function submitImage(input: {
  model: string;
  prompt: string;
  aspectRatio: AspectRatio | "2:3";
  quality?: "low" | "medium" | "high";
  resolution?: "1k" | "2k" | "4k";
  referenceImageUrls?: Array<string | undefined>;
  negativePrompt?: string;
  // 畫面文字語系；model 以 IMAGE_ROUTE_BY_SCENE_TEXT 為準。
  sceneTextLanguage?: SceneTextLanguage;
  // 導演 slug；Explainer 類型分鏡畫格改走 Nano Banana 2.1。
  skillSlug?: string;
}, options: { webhook?: boolean } = {}) {
  const route = resolveImageRoute(input.sceneTextLanguage, input.skillSlug);
  const refs = (input.referenceImageUrls || []).filter(
    (url): url is string => Boolean(url),
  );
  // Explicit Seedream stays on OpenRouter. Explicit Nano Banana, including the
  // old OpenRouter slug, is sent to Google AI Studio. Other callers follow the route.
  const studioModel = googleStudioImageModel(input.model);
  const model =
    input.model === SEEDREAM_5_PRO_IMAGE_MODEL
      ? input.model
      : studioModel || imageModelForSubmit(route, refs.length > 0);
  // Ideogram takes one image. The first URL is the composition lock, or the
  // character blueprint when this still has no lock yet. A contact sheet would
  // be drawn as a row of pictures.
  const imageUrls = isIdeogram(model)
    ? refs.slice(0, 1)
    : await referenceUrlsForModel(model, refs);

  const studio = googleStudioImageModel(model);
  if (model !== SEEDREAM_5_PRO_IMAGE_MODEL && (studio || route.backend === "google")) {
    return submitGoogleStudioImage({
      model: studio || NANO_BANANA_2_1_IMAGE_MODEL,
      prompt: input.prompt,
      aspectRatio: input.aspectRatio,
      resolution: input.resolution || "1k",
      referenceImageUrls: imageUrls,
    });
  }

  if (route.backend === "openrouter" || model === SEEDREAM_5_PRO_IMAGE_MODEL) {
    return submitOpenRouterImage({
      model,
      prompt: input.prompt,
      aspectRatio: input.aspectRatio,
      quality: input.quality || "medium",
      resolution: input.resolution || "1k",
      referenceImageUrls: imageUrls,
    });
  }

  if (route.backend === "alicloud") {
    if (input.aspectRatio === "2:3") {
      throw new Error("這條產圖路由不接受 2:3");
    }
    return submitAlicloudImage({
      model,
      prompt: input.prompt,
      aspectRatio: input.aspectRatio,
      referenceImageUrls: input.referenceImageUrls,
      negativePrompt: input.negativePrompt,
    });
  }

  const client = assertHiggsfieldConfigured();
  const webhook = options.webhook === false ? undefined : webhookOptions();

  if (isQwenImage3(model)) {
    return client.subscribe(model, {
      input: {
        prompt: input.prompt,
        aspect_ratio: input.aspectRatio,
        quality: input.quality || "medium",
        ...(imageUrls.length ? { image_urls: imageUrls } : {}),
      },
      withPolling: false,
      webhook,
    });
  }

  // quality is only low or medium; resolution is 1k or 2k. Up to 10 image_urls.
  if (isGrokImage(model)) {
    return client.subscribe(model, {
      input: {
        prompt: input.prompt,
        aspect_ratio: input.aspectRatio,
        quality: input.quality === "low" ? "low" : "medium",
        resolution: input.resolution === "2k" ? "2k" : "1k",
        ...(imageUrls.length ? { image_urls: imageUrls } : {}),
      },
      withPolling: false,
      webhook,
    });
  }

  // One reference, no extra fields. rendering_speed QUALITY keeps the glyphs.
  if (isIdeogram(model)) {
    const prompt =
      input.prompt.length > IDEOGRAM_PROMPT_MAX
        ? input.prompt.slice(0, IDEOGRAM_PROMPT_MAX)
        : input.prompt;
    const imageUrl = imageUrls[0];
    return client.subscribe(model, {
      input: {
        prompt,
        aspect_ratio: input.aspectRatio,
        rendering_speed: "QUALITY",
        ...(imageUrl ? { image_url: imageUrl, image_weight: 45 } : {}),
      },
      withPolling: false,
      webhook,
    });
  }

  // Flare / Sunburst: omit image_urls to generate; pass every blueprint to edit.
  // enhance_prompt stays off so the storyboard wording is not rewritten.
  if (isMarketingStudio(model)) {
    return client.subscribe(model, {
      input: {
        prompt: input.prompt,
        aspect_ratio: input.aspectRatio,
        quality: input.quality || "medium",
        resolution: input.resolution || "1k",
        enhance_prompt: false,
        ...(imageUrls.length ? { image_urls: imageUrls } : {}),
      },
      withPolling: false,
      webhook,
    });
  }

  const common = {
    prompt: input.prompt,
    aspect_ratio: imageAspectRatio(model, input.aspectRatio),
    quality: input.quality || "medium",
    ...(/gpt-image/i.test(model) ? { background: "opaque" } : {}),
  };

  if (refs.length && /gpt-image/i.test(model)) {
    return client.subscribe(`${model}/edit`, {
      input: { ...common, image_urls: refs },
      withPolling: false,
      webhook,
    });
  }

  return client.subscribe(model, {
    input: {
      ...common,
      resolution: input.resolution || "1k",
      ...imageRefs(refs),
    },
    withPolling: false,
    webhook,
  });
}

// Backwards-compatible alias.
export const submitCharacterStill = submitImage;

export type SubmitClipVideoInput = {
  prompt: string;
  motionPrompt?: string;
  expressiveness?: "low" | "medium" | "high";
  language?: VoLanguage;
  spokenScript?: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  startImageUrl: string;
  endImageUrl?: string;
  characterImageUrl?: string;
  sceneImageUrl?: string;
  audioUrl?: string;
  referenceVideoUrl?: string;
  referenceAudioUrl?: string;
  model?: string;
  skillSlug?: string;
  styleId?: string;
  style?: { id?: string; baseStyleId?: string } | null;
  videoQualityTier?: VideoQualityTier;
};

export async function submitClipVideo(
  input: SubmitClipVideoInput,
  options?: { fetch?: typeof fetch; callbackUrl?: string | null },
) {
  const provider = clipVideoProvider();
  const styleRef = input.style ?? input.styleId;
  const styleObj = typeof styleRef === "string" ? { id: styleRef } : styleRef;
  const model =
    input.model ||
    (input.audioUrl
      ? OPENROUTER_HEYGEN_AVATAR_IV_VIDEO_MODEL
      : clipVideoModel(styleRef, input.skillSlug));
  const fallbackModel = isRealisticStyle(styleObj)
    ? OPENROUTER_HAILUO_3_VIDEO_MODEL
    : OPENROUTER_WAN_3_VIDEO_MODEL;
  const effectiveVideoPrompt =
    model === OPENROUTER_HEYGEN_AVATAR_IV_VIDEO_MODEL ||
    Boolean(input.audioUrl) ||
    isDiagramExplainerSkill(input.skillSlug)
      ? input.prompt
      : formatCameraFirstVideoPrompt({
          prompt: input.prompt,
          motionCamera: input.motionPrompt,
        });
  if (provider === "openrouter" || argolinkSeedModel(model)) {
    return submitOpenRouterClipVideo(
      {
        model,
        fallbackModel,
        prompt: effectiveVideoPrompt,
        motionPrompt: input.motionPrompt,
        expressiveness: input.expressiveness,
        language: input.language,
        spokenScript: input.spokenScript,
        aspectRatio: input.aspectRatio,
        durationSeconds: input.durationSeconds,
        startImageUrl: input.startImageUrl,
        endImageUrl: input.endImageUrl,
        audioUrl: input.audioUrl,
      },
      options,
    );
  }
  if (provider !== "higgsfield") {
    throw new Error("clip video must use OpenRouter or Higgsfield first and last frames");
  }

  const client = assertHiggsfieldConfigured();
  // Start-only directors omit the end image; talking-head directors send both frames.
  const body =
    model === SEEDANCE_2_VIDEO_MODEL
      ? seedanceClipVideoInput({ ...input, prompt: effectiveVideoPrompt })
      : h3ClipVideoInput({ ...input, prompt: effectiveVideoPrompt });
  return client.subscribe(model, {
    input: body,
    withPolling: false,
    webhook: webhookOptions(),
  });
}

export async function fetchHiggsfieldStatus(statusUrl: string) {
  if (isComfyPromptStatusUrl(statusUrl)) {
    return fetchComfyPromptStatus(statusUrl);
  }
  if (isMinimaxVideoStatusUrl(statusUrl)) {
    return fetchMinimaxVideoStatus(statusUrl);
  }
  if (isOpenRouterStatusUrl(statusUrl) || isArgolinkMediaStatusUrl(statusUrl)) {
    return fetchOpenRouterStatus(statusUrl);
  }
  if (isAlicloudStatusUrl(statusUrl)) {
    return fetchAlicloudStatus(statusUrl);
  }

  const credentials = process.env.HF_CREDENTIALS ||
    (process.env.HF_API_KEY_ID && process.env.HF_API_KEY_SECRET
      ? `${process.env.HF_API_KEY_ID}:${process.env.HF_API_KEY_SECRET}`
      : "");
  const response = await fetch(statusUrl, {
    headers: credentials
      ? { Authorization: `Key ${credentials}` }
      : undefined,
  });
  if (!response.ok) {
    throw new Error(`影片產生狀態查詢失敗（${response.status}）`);
  }
  return response.json() as Promise<{
    status: string;
    request_id: string;
    status_url?: string;
    images?: Array<{ url: string }>;
    video?: { url: string };
  }>;
}

export { mediaUrlFromResponse };
