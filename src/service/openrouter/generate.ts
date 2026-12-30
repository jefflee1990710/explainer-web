import { argolinkSeedModel, argolinkSeedVideoBody, submitArgolinkSeedVideo, isArgolinkMediaStatusUrl, fetchArgolinkSeedStatus } from "@/service/argolink/seed-media";
import { assertOpenRouterMediaPricing } from "./media-price";
import { canFallbackFromArgolink, sharedSeedOpenRouterModel } from "./seed-fallback";
import type { GenerationStatus } from "@/model/generation-job";
import type { AspectRatio, VoLanguage } from "@/model/project";
import type { GenerationSubmitResult } from "@/service/alicloud/generate";
import { planTalkingHeadFacialExpressionArc } from "@/service/director/talking-performance";
import { providerErrorMessage } from "@/service/generation/provider-error";
import { talkingHeadLanguageName } from "@/service/minimax/talking-head-reference";
import {
  OPENROUTER_ACCOUNT_IMAGE_MODELS,
  openRouterAccountVideoAspect,
  openRouterAccountVideoDuration,
  openRouterAccountVideoListsDuration,
  openRouterAccountVideoResolution,
} from "@/service/openrouter/account-media-models";
import { openRouterVideoCallbackUrl } from "@/service/openrouter/callback-url";

export const OPENROUTER_BASE_URL = "https://openrouter.ai";
export const OPENROUTER_IMAGES_URL = `${OPENROUTER_BASE_URL}/api/v1/images`;
export const OPENROUTER_VIDEOS_URL = `${OPENROUTER_BASE_URL}/api/v1/videos`;

export const OPENROUTER_SEEDREAM_5_PRO_IMAGE_MODEL = "bytedance-seed/seedream-5-0-pro";
export const OPENROUTER_SEEDREAM_5_LITE_IMAGE_MODEL = "bytedance-seed/seedream-5-0-lite";
// OpenRouter slug. Explainer frames call Google AI Studio `gemini-nano-banana-2.1` instead.
export const OPENROUTER_NANO_BANANA_2_1_IMAGE_MODEL = "google/gemini-nano-banana-2.1";
export const OPENROUTER_GPT_5_IMAGE_MODEL = "openai/gpt-5-image";
export const OPENROUTER_HAILUO_3_VIDEO_MODEL = "minimax/hailuo-3";
export const OPENROUTER_HEYGEN_AVATAR_IV_VIDEO_MODEL = "heygen/avatar-iv";
export const OPENROUTER_HEYGEN_AVATAR_6_VIDEO_MODEL = "heygen/heygen-avatar-6";
export const OPENROUTER_HEYGEN_AVATAR_6_TURBO_VIDEO_MODEL = "heygen/heygen-avatar-6-turbo";
export const OPENROUTER_HEYGEN_VIDEO_1_MODEL = "heygen/heygen-video-1";

// Avatar 6 and Avatar 6 Turbo: length follows the audio, no duration or aspect_ratio fields.
export function isOpenRouterHeyGenAvatar6Model(model: string): boolean {
  return (
    model === OPENROUTER_HEYGEN_AVATAR_6_VIDEO_MODEL ||
    model === OPENROUTER_HEYGEN_AVATAR_6_TURBO_VIDEO_MODEL
  );
}

// Photo + audio HeyGen avatars whose video length follows the wired audio.
export function isOpenRouterHeyGenAvatarModel(model: string | undefined): boolean {
  if (!model) return false;
  return model === OPENROUTER_HEYGEN_AVATAR_IV_VIDEO_MODEL || isOpenRouterHeyGenAvatar6Model(model);
}
export const OPENROUTER_SEEDANCE_2_VIDEO_MODEL = "bytedance/seedance-2.0";
export const OPENROUTER_SEEDANCE_2_FAST_VIDEO_MODEL = "bytedance/seedance-2.0-fast";
export const OPENROUTER_SEEDANCE_2_MINI_VIDEO_MODEL = "bytedance/seedance-2.0-mini";
export const OPENROUTER_WAN_3_VIDEO_MODEL = "alibaba/wan-3.0";

type FetchOptions = {
  fetch?: typeof fetch;
};

export function openRouterApiKey() {
  return (process.env.OPENROUTER_API_KEY || "").trim();
}

export function hasOpenRouterKey() {
  return Boolean(openRouterApiKey());
}

export function assertOpenRouterKey() {
  const key = openRouterApiKey();
  if (!key) {
    throw new Error("尚未設定 OPENROUTER_API_KEY");
  }
  return key;
}

export function isOpenRouterStatusUrl(url?: string | null): boolean {
  if (!url) return false;
  return /^https:\/\/openrouter\.ai\/api\/v1\/videos\//i.test(url);
}

export function openRouterAuthHeaders(url?: string | null): Record<string, string> | undefined {
  if (!isOpenRouterStatusUrl(url)) return undefined;
  const key = openRouterApiKey();
  return key ? { Authorization: `Bearer ${key}` } : undefined;
}

// OpenAI GPT Image models on OpenRouter accept 1:1 / 3:2 / 2:3 / auto.
// Map 16:9 -> 3:2 and 9:16 / 3:4 -> 2:3; Seedream and video keep the exact ratio.
export function openRouterImageAspectRatio(
  model: string,
  ratio: string,
): string {
  if (!/gpt-5-image|gpt-image-1/i.test(model)) return ratio;
  if (ratio === "16:9") return "3:2";
  if (ratio === "9:16" || ratio === "2:3" || ratio === "3:4") return "2:3";
  return "1:1";
}

export const OPENROUTER_VIDEO_PROMPT_MAX = 6800;

function clampVideoDurationSeconds(seconds: number) {
  return Math.min(15, Math.max(5, Math.round(seconds)));
}

// MiniMax Hailuo 3 enforces a 7000-char limit on prompt text. Preserve the opening
// choreography/voice lock and the closing dialogue/pronunciation lock when trimming.
export function capOpenRouterVideoPrompt(prompt: string, maxChars = OPENROUTER_VIDEO_PROMPT_MAX): string {
  if (prompt.length <= maxChars) return prompt;
  const tailBudget = Math.min(1950, Math.floor(maxChars * 0.3));
  const headBudget = maxChars - tailBudget - 1;
  return `${prompt.slice(0, headBudget).trimEnd()}\n${prompt.slice(prompt.length - tailBudget).trimStart()}`;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

// OpenRouter and HeyGen hide the upstream reason under error.metadata.raw or data.error.
function openRouterError(body: Record<string, unknown>): string | undefined {
  return providerErrorMessage(body);
}

function nsfwFrom(error?: string): GenerationStatus | undefined {
  if (!error) return undefined;
  if (/nsfw|sensitive|content.?policy|content.?moderat|safety|inappropriate|moderation/i.test(error)) {
    return "nsfw";
  }
  return undefined;
}

// ByteDance Seedance rejects input frames whose character face triggers its
// real-person privacy filter (`InputImageSensitiveContentDetected.PrivacyInformation`).
export function isSeedanceRealPersonRejection(error?: string): boolean {
  if (!error) return false;
  return /InputImageSensitiveContentDetected|PrivacyInformation|may contain real person/i.test(error);
}

export function openRouterImageBody(input: {
  model: string;
  prompt: string;
  aspectRatio: string;
  quality?: "low" | "medium" | "high";
  resolution?: "1k" | "2k" | "4k";
  referenceImageUrls?: Array<string | undefined>;
}) {
  const refs = (input.referenceImageUrls || []).filter((url): url is string => Boolean(url));
  const account = OPENROUTER_ACCOUNT_IMAGE_MODELS.find((row) => row.id === input.model);
  const isOpenAiImage = /^openai\//i.test(input.model);
  // Seedream 5.0 Lite only accepts 2K / 4K; Seedream 5.0 Pro accepts 1K / 2K;
  // Nano Banana 2.1 accepts 1K / 2K / 4K.
  const isSeedreamLite = input.model === OPENROUTER_SEEDREAM_5_LITE_IMAGE_MODEL;
  const isNanoBanana21 = input.model === OPENROUTER_NANO_BANANA_2_1_IMAGE_MODEL;
  const requestedResolution = isSeedreamLite
    ? input.resolution === "4k"
      ? "4K"
      : "2K"
    : isNanoBanana21 && input.resolution === "4k"
      ? "4K"
      : input.resolution === "2k" || input.resolution === "4k"
        ? "2K"
        : "1K";
  const resolution =
    account && account.resolutions.length === 0
      ? undefined
      : account && !account.resolutions.includes(requestedResolution)
        ? (["1K", "2K", "4K", "1.5K", "768", "512"].find((value) =>
            account.resolutions.includes(value),
          ) ?? account.resolutions[0])
        : requestedResolution;
  const requestedAspect = openRouterImageAspectRatio(input.model, input.aspectRatio);
  const aspectRatio =
    account && account.aspects.length > 0 && !account.aspects.includes(requestedAspect)
      ? (["1:1", "16:9", "9:16", "3:2", "2:3", "4:3", "3:4"].find((value) =>
          account.aspects.includes(value),
        ) ?? account.aspects[0])
      : requestedAspect;
  const includeAspect = !account || account.aspects.length > 0;
  return {
    model: input.model,
    prompt: input.prompt,
    ...(includeAspect ? { aspect_ratio: aspectRatio } : {}),
    ...(isOpenAiImage
      ? {
          quality: input.quality || "medium",
          background: "opaque" as const,
        }
      : resolution
        ? { resolution }
        : {}),
    ...(refs.length > 0
      ? {
          input_references: refs.map((url) => ({
            type: "image_url" as const,
            image_url: { url },
          })),
        }
      : {}),
  };
}

export async function submitOpenRouterImage(
  input: {
    model: string;
    prompt: string;
    aspectRatio: string;
    quality?: "low" | "medium" | "high";
    resolution?: "1k" | "2k" | "4k";
    referenceImageUrls?: Array<string | undefined>;
  },
  options?: FetchOptions,
): Promise<GenerationSubmitResult> {
  // Normalize saved Seedream aliases before the only paid request.
  const seed = argolinkSeedModel(input.model);
  if (seed) {
    const model = sharedSeedOpenRouterModel(input.model, "image");
    if (!model) throw new Error(`不支援的 Seedream 圖片模型：${input.model}`);
    const account = OPENROUTER_ACCOUNT_IMAGE_MODELS.find(row => row.id === model);
    if (!account?.aspects.includes(input.aspectRatio)) throw new Error("Seedream 不支援此圖片比例");
    const refs = [...new Set(input.referenceImageUrls?.map(url => url?.trim()).filter(Boolean))];
    if (refs.length > account.refMax) throw new Error(`Seedream 最多支援 ${account.refMax} 張參考圖`);
    input = { ...input, model, referenceImageUrls: refs };
  }
  const key = assertOpenRouterKey();
  const fetchFn = options?.fetch ?? fetch;
  const payload = JSON.stringify(openRouterImageBody(input));
  let response: Response | undefined;
  try {
    response = await fetchFn(OPENROUTER_IMAGES_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: payload,
      signal: AbortSignal.timeout(180_000),
    });
  } catch (error) {
    // Never resubmit a Seedream request after ambiguous network failure.
    if (seed || options?.fetch) throw error;
    const fallbackBody = JSON.stringify(
      openRouterImageBody({
        ...input,
        resolution: "1k",
      }),
    );
    let lastErr: unknown = error;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        response = await fetchFn(OPENROUTER_IMAGES_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${key}`,
            "Content-Type": "application/json",
          },
          body: fallbackBody,
          signal: AbortSignal.timeout(180_000),
        });
        break;
      } catch (retryErr) {
        lastErr = retryErr;
      }
    }
    if (!response) throw lastErr;
  }

  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  const error = openRouterError(body);
  if (!response.ok) {
    throw new Error(error || `OpenRouter 圖片產生失敗（${response.status}）`);
  }

  const data = Array.isArray(body.data) ? body.data : [];
  const first = asRecord(data[0]);
  const b64 = typeof first.b64_json === "string" && first.b64_json ? first.b64_json : undefined;
  const directUrl = typeof first.url === "string" && first.url ? first.url : undefined;
  const mediaType =
    typeof first.media_type === "string" && first.media_type ? first.media_type : "image/png";
  const imageUrl = directUrl || (b64 ? `data:${mediaType};base64,${b64}` : undefined);

  if (!imageUrl) {
    throw new Error(error || "OpenRouter 未回傳圖片");
  }

  return {
    request_id:
      (typeof body.id === "string" && body.id) ||
      (typeof body.generation_id === "string" && body.generation_id) ||
      crypto.randomUUID(),
    status: nsfwFrom(error) || "completed",
    images: [{ url: imageUrl }],
    ...(error ? { error } : {}),
  };
}

export const DEFAULT_VIDEO_GENERATION_RESOLUTION = "720p";

// Clip video generation resolution (e.g. 720p, 1080p, 2K). Defaults to 720p and can be overridden via VIDEO_GENERATION_RESOLUTION in .env.
export function clipVideoResolution(
  envValue = process.env.VIDEO_GENERATION_RESOLUTION,
): string {
  const trimmed = (envValue || "").trim();
  return trimmed || DEFAULT_VIDEO_GENERATION_RESOLUTION;
}

export type OpenRouterVideoInputReference =
  | { type: "image_url"; image_url: { url: string } }
  | { type: "video_url"; video_url: { url: string } }
  | { type: "audio_url"; audio_url: { url: string } };

export type OpenRouterVideoFrameImage = {
  type: "image_url";
  image_url: { url: string };
  frame_type: "first_frame" | "last_frame";
};

export type OpenRouterClipVideoRequestBody = {
  model: string;
  prompt: string;
  aspect_ratio?: string;
  duration?: number;
  resolution?: string;
  generate_audio?: boolean;
  callback_url?: string;
  motion_prompt?: string;
  expressiveness?: "low" | "medium" | "high";
  // Avatar 6 passthrough (the only extra field OpenRouter allows for that model).
  motion_expressiveness?: "less" | "default";
  frame_images?: OpenRouterVideoFrameImage[];
  input_references?: OpenRouterVideoInputReference[];
};

export const HEYGEN_AVATAR_IV_MOTION_PROMPT =
  "Keep the exact framing, warm 3400K–4200K golden-amber indoor lighting and warm colour temperature (warm creamy highlights, warm healthy skin undertones, and warm room tones — never shift toward cold blue, cyan, or clinical grey white balance), background, and the on-screen subtitle card from the reference image completely fixed and visible from 0.0s through the final frame — never erase, hide, fade, or alter the on-screen subtitle text. Add subtle organic handheld micro-sway of about 1–2 degrees (never a locked statue, never large pans or zooms). Keep the speaker facing the camera with eyes locked on the camera lens center. PRIORITY 1 — EXPRESSIVE, READABLE CONTENT-DRIVEN MICRO-EXPRESSIONS (NEVER A FROZEN POKER FACE, NEVER JUST LAUGH): (1) Animate clear, natural, human-scale micro-expressions (~3–4mm brow and eye aperture shifts, 2–3° head tilts, nods, and shakes, and subtle 1–2° torso leans on emphasis — neither stiff/frozen nor theatrical eye-squinting laughs or big toothy grins); (2) Actively vary the facial expression across sentences to match the Director's choreography: show a noticeable inquisitive inner-brow lift and alert widened eyes with a 2° head tilt on opening questions; visibly drop any smile into a serious, concerned, empathetic expression with a clear brow furrow and a 2–3° head shake on problem or pain-point sentences; shift to an earnest, confident gaze with a 2–3° prosodic nod on solution/value sentences; and brighten the eyes with a warm brow lift and a gentle closed-lip half-smile on positive highlights and the closing CTA. PRIORITY 2 — PHONEME-ACCURATE CANTONESE & ENGLISH CO-ARTICULATED LIP-SYNC: (1) Natural ~20–25% conversational vertical jaw opening (never gape wide like a puppet); (2) Mandatory bilabial `-m / m / b / p` lip closure — on every syllable that starts or ends with a bilabial consonant (such as Cantonese `冇 mou5`, `諗 nam2`, `點 dim2`, `咁 gam3` or English `m/b/p`), the upper and lower lips MUST briefly press completely closed together before releasing into the next syllable (never leave the mouth hanging open across a `-m` coda); (3) Subtle, restrained lip rounding on `o / u / w / gw` vowels (such as `過 gwo3`, `都 dou1`, `做 zou6`) — form only a small, soft, natural horizontal-oval lip rounding with relaxed cheeks, NEVER a tight puckered fish-mouth or a huge circular cartoon O-mouth, and NEVER close or squint the eyes while rounding the lips; (4) Lower lip cushions and covers the lower teeth at all times (never expose both rows of teeth, never rubbery whole-face warp, never grimace).";

export const HEYGEN_AVATAR_IV_FULL_BODY_MOTION_PROMPT =
  "Keep the exact framing, warm 3400K–4200K golden-amber indoor lighting and warm colour temperature (warm creamy highlights, warm healthy skin undertones, and warm room tones — never shift toward cold blue, cyan, or clinical grey white balance), background, and the on-screen subtitle card from the reference image completely fixed and visible from 0.0s through the final frame — never erase, hide, fade, or alter the on-screen subtitle text. Keep both arms and hands calm, relaxed, and still down at the sides/pocket throughout the video — NO hand gestures, NO waving, NO raising arms, and NO blurry hand motion. Add subtle, natural human breathing and clear 2–3 degree head nods, tilts, or shakes matching the sentence meaning while facing the camera. PRIORITY 1 — EXPRESSIVE, READABLE CONTENT-DRIVEN MICRO-EXPRESSIONS (NEVER A FROZEN POKER FACE, NEVER JUST LAUGH): Animate clear, readable ~3–4mm brow and eye micro-expressions with 2–3° head language (ZERO eye-squinting laughs, ZERO big toothy grins) that visibly shift based on the text content — inquisitive brow lift and head tilt on questions, serious un-smiled brow furrow and gentle head shake on problems/pain points, earnest confident nod on solutions, and brightened eyes with a warm closed-lip half-smile on positive reveals and the closing CTA. PRIORITY 2 — PHONEME-ACCURATE CANTONESE & ENGLISH CO-ARTICULATED LIP-SYNC: (1) Natural ~20–25% vertical jaw opening (never gape wide); (2) Mandatory bilabial `-m / m / b / p` lip closure — on every syllable with a bilabial consonant or `-m` coda (such as `冇 mou5`, `諗 nam2`, `點 dim2`), the upper and lower lips MUST press cleanly closed together before releasing into the next syllable (never leave the mouth hanging open on `諗`); (3) Subtle, restrained lip rounding on `o / u / w / gw` vowels (such as `過 gwo3`, `都 dou1`, `做 zou6`) — form only a small, soft, natural lip rounding with relaxed cheeks, NEVER a tight pucker or huge circular cartoon O-mouth, and keep the eyes calmly open (no squinting or closing eyes on rounded vowels); (4) Lower lip cushions and covers the lower teeth at all times (never show both rows of teeth, never rubbery face warp). Natural blinks every few seconds while eyes stay engaged on the lens.";

// Used when an Avatar 6 node has no prompt wired.
export const HEYGEN_AVATAR_6_DEFAULT_PROMPT =
  "A natural, expressive talking-head delivery lip-synced to the reference audio. Keep the framing, lighting, and background from the reference image unchanged, with eyes on the camera.";

export function heyGenAvatarIvLanguageSpeechLock(
  language?: VoLanguage,
  spokenScript?: string,
): string {
  const langName = talkingHeadLanguageName(language);
  const cleanScript = spokenScript?.trim();
  const parts: string[] = [];
  if (langName) {
    parts.push(
      `Speaking in ${langName}. Synchronize mouth visemes, jaw opening, tongue placement, and lip closures word-for-word to the ${langName} reference audio; drop any resting smile while speaking so vowels and consonants articulate cleanly.`,
    );
  }
  if (cleanScript) {
    parts.push(`Spoken line${langName ? ` in ${langName}` : ""}: "${cleanScript}"`);
  }
  return parts.join(" ");
}

function heyGenAvatarIvBasePromptForLanguage(
  poseId?: string | null,
  language?: VoLanguage,
): string {
  const fullBody = poseId === "full-body" || poseId === "waist-up";
  const holdsLittleMic =
    !poseId || poseId === "collarbone-close" || poseId === "waist-up";
  const handheldSelfie = poseId === "handheld-selfie";
  const poseClause = handheldSelfie
    ? "Keep the extended selfie arm anchored toward the camera corner as if holding the smartphone in one hand, with organic handheld phone selfie sway and occasional slight handheld camera shake (2–4 degrees of natural wrist drift and occasional subtle shake bursts so it looks 100% like a real person filming themselves on a phone). "
    : holdsLittleMic
      ? "Keep the hand holding the compact matte-black wireless lavalier microphone steady near the collarbone / upper chest throughout the video (never drop, wave, or morph the wireless lavalier microphone). "
      : "";
  const rawBase =
    poseClause +
    (fullBody
      ? HEYGEN_AVATAR_IV_FULL_BODY_MOTION_PROMPT
      : HEYGEN_AVATAR_IV_MOTION_PROMPT);
  if (!language || language === "yue") {
    return rawBase;
  }
  const langName = talkingHeadLanguageName(language) || "English";
  return rawBase.replace(
    /PRIORITY 2 — PHONEME-ACCURATE CANTONESE & ENGLISH CO-ARTICULATED LIP-SYNC:[\s\S]*$/,
    `PRIORITY 2 — PHONEME-ACCURATE ${langName.toUpperCase()} CO-ARTICULATED LIP-SYNC: (1) Drop any resting closed-lip smile as soon as speech begins and open the mouth naturally (~30–45% conversational vertical jaw opening on stressed ${langName} vowels, never clamping the teeth shut or holding a fixed grin while talking); (2) Crisp bilabial m/b/p lip closure and labiodental f/v articulation matched strictly to the reference audio waveform; (3) Natural relaxed lip rounding on rounded vowels without cartoon O-mouth or rubbery cheek distortion; (4) Settle the mouth cleanly at speech pauses and at the end of the line.`,
  );
}

export function heyGenAvatarIvMotionPrompt(
  poseId?: string | null,
  options?: {
    spokenScript?: string;
    directorMotionNote?: string;
    motionPrompt?: string;
    language?: VoLanguage;
  },
): string {
  const base = heyGenAvatarIvBasePromptForLanguage(poseId, options?.language);
  const langLock = heyGenAvatarIvLanguageSpeechLock(
    options?.language,
    options?.spokenScript,
  );
  const withLang = (body: string) => (langLock ? `${langLock} ${body}` : body);

  if (options?.motionPrompt?.trim()) {
    const cleanedMotion = options.motionPrompt
      .replace(/\s*(?:Realism:|真實感：)[\s\S]*$/i, "")
      .trim();
    if (cleanedMotion) return withLang(`${base} ${cleanedMotion}`);
  }
  const directorArcMatch = options?.directorMotionNote?.match(
    /(?:Director sentence-by-sentence facial expression choreography|Director content-driven micro-expression plan|導演逐句微表情(?:編排|規劃))[^]*?(?=\s*(?:Realism:|真實感：)|$)/,
  );
  if (directorArcMatch?.[0]) {
    return withLang(`${base} ${directorArcMatch[0].trim()}`);
  }
  if (options?.spokenScript?.trim()) {
    const fallbackArc = planTalkingHeadFacialExpressionArc(
      options.spokenScript,
      options.language,
    );
    if (fallbackArc) return withLang(`${base} ${fallbackArc}`);
  }
  return withLang(base);
}

export function openRouterVideoAudioLipSyncBody(input: {
  model?: string;
  prompt?: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  videoUrl: string;
  audioUrl: string;
  callbackUrl?: string;
}): OpenRouterClipVideoRequestBody {
  const model = input.model || OPENROUTER_HEYGEN_VIDEO_1_MODEL;
  return {
    model,
    prompt:
      input.prompt ||
      "Synchronize the speaker lip movement to the reference audio while keeping the source video framing, motion from start to end, lighting, and on-screen subtitle unchanged.",
    aspect_ratio: input.aspectRatio,
    duration: clampVideoDurationSeconds(input.durationSeconds),
    resolution: "2K",
    ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
    input_references: [
      {
        type: "video_url" as const,
        video_url: { url: input.videoUrl },
      },
      {
        type: "audio_url" as const,
        audio_url: { url: input.audioUrl },
      },
    ],
  };
}

export function openRouterHeyGenAudioVideoBody(input: {
  model?: string;
  canvasPrompt?: boolean;
  motionExpressiveness?: "less" | "default";
  prompt: string;
  motionPrompt?: string;
  expressiveness?: "low" | "medium" | "high";
  language?: VoLanguage;
  spokenScript?: string;
  aspectRatio: AspectRatio;
  durationSeconds?: number;
  resolution?: string;
  startImageUrl: string;
  audioUrl: string;
  callbackUrl?: string;
}): OpenRouterClipVideoRequestBody {
  const model = input.model || OPENROUTER_HEYGEN_AVATAR_IV_VIDEO_MODEL;
  const configured = clipVideoResolution();
  const references: OpenRouterVideoInputReference[] = [
    { type: "image_url", image_url: { url: input.startImageUrl } },
    { type: "audio_url", audio_url: { url: input.audioUrl } },
  ];
  if (isOpenRouterHeyGenAvatar6Model(model)) {
    // OpenRouter lists no durations or aspect ratios for Avatar 6, so sending either is rejected.
    return {
      model,
      prompt: capOpenRouterVideoPrompt(input.prompt.trim() || HEYGEN_AVATAR_6_DEFAULT_PROMPT),
      ...(input.motionExpressiveness || input.expressiveness ? {
        motion_expressiveness: input.motionExpressiveness ?? (input.expressiveness === 'low' ? 'less' : 'default'),
      } : {}),
      // Matches defaultOpenRouterVideoResolution so the request and the charge use one tier.
      resolution: "1080p",
      ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
      input_references: references,
    };
  }
  if (model === OPENROUTER_HEYGEN_VIDEO_1_MODEL) {
    // Video 1 is a scene model: keep image+audio as references and allow 5–30s.
    const requested = Math.round(input.durationSeconds ?? 5);
    return {
      model,
      prompt: capOpenRouterVideoPrompt(input.prompt.trim()),
      aspect_ratio: input.aspectRatio,
      duration: Math.min(30, Math.max(5, requested)),
      resolution: input.resolution?.trim() || "1080p",
      generate_audio: true,
      ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
      input_references: references,
    };
  }
  const isAvatarIv = model === OPENROUTER_HEYGEN_AVATAR_IV_VIDEO_MODEL;
  const langLock = isAvatarIv
    ? heyGenAvatarIvLanguageSpeechLock(input.language, input.spokenScript)
    : "";
  const appendLangLockIfMissing = (text: string) => {
    if (!langLock) return text;
    const langName = talkingHeadLanguageName(input.language);
    if (langName && text.includes(`Speaking in ${langName}`)) return text;
    return `${langLock} ${text}`.trim();
  };
  // Canvas prompts are explicit motion directions; Director clip text can be narration.
  const hasKnownAvatarPrompt =
    input.canvasPrompt ||
    input.prompt.startsWith(HEYGEN_AVATAR_IV_FULL_BODY_MOTION_PROMPT) ||
    input.prompt.startsWith(HEYGEN_AVATAR_IV_MOTION_PROMPT) ||
    /^Speaking in /i.test(input.prompt) ||
    Boolean(input.language || input.spokenScript);
  const effectivePrompt = isAvatarIv
    ? hasKnownAvatarPrompt && input.prompt.trim()
      ? capOpenRouterVideoPrompt(appendLangLockIfMissing(input.prompt.trim()))
      : capOpenRouterVideoPrompt(
          appendLangLockIfMissing(
            heyGenAvatarIvBasePromptForLanguage(undefined, input.language),
          ),
        )
    : capOpenRouterVideoPrompt(input.prompt);
  const nativeMotionPrompt = isAvatarIv
    ? capOpenRouterVideoPrompt(
        appendLangLockIfMissing(input.motionPrompt?.trim() || effectivePrompt),
      )
    : undefined;
  const nativeExpressiveness = isAvatarIv
    ? input.expressiveness || "low"
    : undefined;
  return {
    model,
    prompt: effectivePrompt,
    ...(nativeMotionPrompt ? { motion_prompt: nativeMotionPrompt } : {}),
    ...(nativeExpressiveness ? { expressiveness: nativeExpressiveness } : {}),
    aspect_ratio: input.aspectRatio,
    ...(isAvatarIv
      ? {}
      : { duration: clampVideoDurationSeconds(input.durationSeconds ?? 5) }),
    resolution: (() => {
      const fallback = isAvatarIv
        ? configured === "720p" && process.env.VIDEO_GENERATION_RESOLUTION === "720p"
          ? "720p"
          : "1080p"
        : configured === "480p"
          ? "480p"
          : configured === "720p"
            ? "768p"
            : "2K";
      return openRouterAccountVideoResolution(model, fallback) ?? fallback;
    })(),
    ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
    input_references: references,
  };
}

export function openRouterClipVideoBody(input: {
  model?: string;
  prompt: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  startImageUrl: string;
  endImageUrl?: string;
  // Public HTTPS receiver. Omitted for localhost; the refresh cron still polls.
  callbackUrl?: string;
}, provider: "argolink" | "openrouter" = "argolink") {
  const model = input.model || OPENROUTER_WAN_3_VIDEO_MODEL;
  const catalogModel = sharedSeedOpenRouterModel(model, "video") ?? model;
  const configured = clipVideoResolution();
  // OpenRouter's minimax/hailuo-3 endpoint only accepts "2K" in supported_resolutions;
  // Wan 3.0 uses "480p" ($0.05/s).
  const resolution =
    model === OPENROUTER_HAILUO_3_VIDEO_MODEL && configured !== "2K"
      ? "2K"
      : model === OPENROUTER_WAN_3_VIDEO_MODEL
        ? "480p"
        : configured;
  const body = {
    model,
    prompt: capOpenRouterVideoPrompt(input.prompt),
    aspect_ratio: input.aspectRatio,
    duration: argolinkSeedModel(model)
      ? openRouterAccountVideoDuration(catalogModel, input.durationSeconds, provider) ?? input.durationSeconds
      : clampVideoDurationSeconds(input.durationSeconds),
    resolution: provider === "openrouter"
      ? openRouterAccountVideoResolution(catalogModel, resolution, provider) ?? resolution
      : resolution,
    generate_audio: true,
    ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
    frame_images: [
      {
        type: "image_url" as const,
        image_url: { url: input.startImageUrl },
        frame_type: "first_frame" as const,
      },
      ...(input.endImageUrl
        ? [
            {
              type: "image_url" as const,
              image_url: { url: input.endImageUrl },
              frame_type: "last_frame" as const,
            },
          ]
        : []),
    ],
  };
  return provider === "argolink" && argolinkSeedModel(model)
    ? { ...argolinkSeedVideoBody(body), model } as unknown as typeof body
    : body;
}

function mapOpenRouterVideoStatus(status: string, error?: string): GenerationStatus {
  const nsfw = nsfwFrom(error);
  if (nsfw) return nsfw;
  const normalized = status.toLowerCase();
  if (normalized === "completed") return "completed";
  if (normalized === "in_progress" || normalized === "processing" || normalized === "running") {
    return "in_progress";
  }
  if (normalized === "failed" || normalized === "cancelled" || normalized === "expired") {
    return "failed";
  }
  return "queued";
}

function resolvePollingUrl(rawPollingUrl: unknown, jobId: string): string {
  if (typeof rawPollingUrl === "string" && rawPollingUrl.trim()) {
    return new URL(rawPollingUrl.trim(), OPENROUTER_BASE_URL).toString();
  }
  return `${OPENROUTER_VIDEOS_URL}/${encodeURIComponent(jobId)}`;
}

function firstStringUrl(list: unknown): string | undefined {
  if (!Array.isArray(list)) return undefined;
  for (const item of list) {
    if (typeof item === "string" && item.trim()) return item.trim();
  }
  return undefined;
}

function resultFromVideoJob(
  body: Record<string, unknown>,
  fallbackStatusUrl?: string,
  model?: string,
): GenerationSubmitResult {
  const id =
    (typeof body.id === "string" && body.id) ||
    (typeof body.generation_id === "string" && body.generation_id) ||
    crypto.randomUUID();
  const statusUrl =
    (typeof body.polling_url === "string" && body.polling_url
      ? resolvePollingUrl(body.polling_url, id)
      : fallbackStatusUrl) || resolvePollingUrl(undefined, id);
  const rawStatus = typeof body.status === "string" ? body.status : "pending";
  const error = openRouterError(body);
  const status = mapOpenRouterVideoStatus(rawStatus, error);
  const signedUrl = firstStringUrl(body.urls);
  const unsignedUrl = firstStringUrl(body.unsigned_urls);
  const videoUrl =
    signedUrl ||
    unsignedUrl ||
    (status === "completed" && typeof body.id === "string" && body.id
      ? `${OPENROUTER_VIDEOS_URL}/${encodeURIComponent(body.id)}/content?index=0`
      : undefined);

  return {
    request_id: id,
    status_url: statusUrl,
    status,
    ...(model ? { model } : {}),
    ...(videoUrl ? { video: { url: videoUrl } } : {}),
    ...(error ? { error } : {}),
  };
}

export async function submitOpenRouterClipVideo(
  input: {
    model?: string;
    fallbackModel?: string;
    prompt: string;
    motionPrompt?: string;
    expressiveness?: "low" | "medium" | "high";
    language?: VoLanguage;
    spokenScript?: string;
    aspectRatio: AspectRatio;
    durationSeconds: number;
    startImageUrl: string;
    endImageUrl?: string;
    audioUrl?: string;
  },
  options?: FetchOptions & { callbackUrl?: string | null },
): Promise<GenerationSubmitResult> {
  let seedFallback = false;
  if (input.model && argolinkSeedModel(input.model)) {
    try { return await submitArgolinkSeedVideo(openRouterClipVideoBody(input) as unknown as Record<string, unknown>, options?.fetch); }
    catch (error) {
      const model = sharedSeedOpenRouterModel(input.model, "video");
      if (!model || !hasOpenRouterKey() || !canFallbackFromArgolink(error)) throw error;
      input = { ...input, model };
      seedFallback = true;
    }
  }
  assertOpenRouterMediaPricing(input.model || OPENROUTER_WAN_3_VIDEO_MODEL, "video");
  const key = assertOpenRouterKey();
  const fetchFn = options?.fetch ?? fetch;
  const callbackUrl =
    options && "callbackUrl" in options
      ? options.callbackUrl || undefined
      : openRouterVideoCallbackUrl();
  const useHeyGenAudio =
    Boolean(input.audioUrl) &&
    (input.model === OPENROUTER_HEYGEN_AVATAR_IV_VIDEO_MODEL ||
      input.model === OPENROUTER_HEYGEN_VIDEO_1_MODEL);
  const reqBody =
    useHeyGenAudio && input.audioUrl
      ? openRouterHeyGenAudioVideoBody({
          model: input.model,
          prompt: input.prompt,
          motionPrompt: input.motionPrompt,
          expressiveness: input.expressiveness,
          language: input.language,
          spokenScript: input.spokenScript,
          aspectRatio: input.aspectRatio,
          durationSeconds: input.durationSeconds,
          startImageUrl: input.startImageUrl,
          audioUrl: input.audioUrl,
          callbackUrl,
        })
      : openRouterClipVideoBody({ ...input, callbackUrl }, seedFallback ? "openrouter" : "argolink");
  let response = await fetchFn(OPENROUTER_VIDEOS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(reqBody),
  });

  let body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  let fallbackUsed: string | undefined;
  if (
    !response.ok &&
    !seedFallback &&
    !useHeyGenAudio &&
    /^bytedance\/seedance/i.test(reqBody.model) &&
    isSeedanceRealPersonRejection(openRouterError(body))
  ) {
    const targetFallbackModel = input.fallbackModel || OPENROUTER_WAN_3_VIDEO_MODEL;
    assertOpenRouterMediaPricing(targetFallbackModel, "video");
    const fallbackBody = openRouterClipVideoBody({
      ...input,
      model: targetFallbackModel,
      callbackUrl,
    });
    fallbackUsed = targetFallbackModel;
    response = await fetchFn(OPENROUTER_VIDEOS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(fallbackBody),
    });
    body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  }
  if (!response.ok) {
    throw new Error(openRouterError(body) || `OpenRouter 影片產生送出失敗（${response.status}）`);
  }
  if (typeof body.id !== "string" || !body.id) {
    throw new Error(openRouterError(body) || "OpenRouter 未回傳影片任務 id");
  }
  return resultFromVideoJob(
    body,
    undefined,
    fallbackUsed ?? (seedFallback ? input.model : undefined),
  );
}

export async function fetchOpenRouterStatus(
  statusUrl: string,
  options?: FetchOptions,
): Promise<GenerationSubmitResult> {
  if (isArgolinkMediaStatusUrl(statusUrl)) return fetchArgolinkSeedStatus(statusUrl, options?.fetch);
  const key = assertOpenRouterKey();
  const fetchFn = options?.fetch ?? fetch;
  const response = await fetchFn(statusUrl, {
    headers: { Authorization: `Bearer ${key}` },
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(openRouterError(body) || `OpenRouter 影片狀態查詢失敗（${response.status}）`);
  }
  return resultFromVideoJob(body, statusUrl);
}

export type OpenRouterCanvasVideoInput = {
  expressiveness?: 'low' | 'medium' | 'high' | 'less' | 'default';
  recordAvatarRequest?: (summary: Record<string, unknown>) => Promise<void>;
  model: string;
  prompt?: string;
  aspectRatio: string;
  durationSeconds?: number;
  resolution?: string;
  startImageUrl?: string;
  endImageUrl?: string;
  referenceImageUrls?: Array<string | undefined>;
  audioUrl?: string;
  videoUrl?: string;
  callbackUrl?: string;
};

// Builds an OpenRouter /api/v1/videos payload for the Interactive Node Canvas Editor.
// Supports pure text-to-video, first/last frame_images, reference input_references,
// and HeyGen Avatar IV audio-driven video without altering Storyboard/Talking Head adapters.
export function openRouterCanvasVideoBody(
  input: OpenRouterCanvasVideoInput,
  provider: "argolink" | "openrouter" = "argolink",
): OpenRouterClipVideoRequestBody {
  const model = input.model;
  if (model === "meta/muse-video-2") {
    if (input.startImageUrl?.trim() || input.endImageUrl?.trim()) {
      throw new Error("Muse Video 2 uses reference images, not fixed first/last frames.");
    }
    if (input.videoUrl?.trim()) {
      throw new Error("Muse Video 2 video references require input-duration billing and are not enabled.");
    }
  }
  const catalogModel = sharedSeedOpenRouterModel(model, "video") ?? model;
  const isHeyGenAudioModel =
    isOpenRouterHeyGenAvatarModel(model) ||
    /heygen\/.*avatar/i.test(model);

  if (isHeyGenAudioModel) {
    const startImageUrl = input.startImageUrl?.trim();
    const audioUrl = input.audioUrl?.trim();
    if (!startImageUrl || !audioUrl) {
      throw new Error("HeyGen 虛擬人需要同時連接起始圖與參考音訊");
    }
    const cleanPrompt = input.prompt?.trim() || "";
    return openRouterHeyGenAudioVideoBody({
      model,
      prompt: cleanPrompt,
      canvasPrompt: true,
      ...(input.expressiveness === 'less' || input.expressiveness === 'default'
        ? { motionExpressiveness: input.expressiveness } : { expressiveness: input.expressiveness }),
      motionPrompt: cleanPrompt || undefined,
      aspectRatio: input.aspectRatio as AspectRatio,
      durationSeconds: input.durationSeconds,
      resolution: input.resolution,
      startImageUrl,
      audioUrl,
      callbackUrl: input.callbackUrl,
    });
  }

  const configured = input.resolution ?? clipVideoResolution();
  const preferredResolution =
    model === OPENROUTER_HAILUO_3_VIDEO_MODEL && configured !== "2K"
      ? "2K"
      : model === OPENROUTER_WAN_3_VIDEO_MODEL
        ? "480p"
        : configured;
  const resolution =
    openRouterAccountVideoResolution(catalogModel, preferredResolution, provider) ?? preferredResolution;
  const requestedDuration = input.durationSeconds ?? 5;
  const duration = openRouterAccountVideoListsDuration(catalogModel, provider)
    ? (openRouterAccountVideoDuration(catalogModel, requestedDuration, provider) ??
      clampVideoDurationSeconds(requestedDuration))
    : undefined;

  const frameImages: OpenRouterVideoFrameImage[] = [];
  if (input.startImageUrl?.trim()) {
    frameImages.push({
      type: "image_url",
      image_url: { url: input.startImageUrl.trim() },
      frame_type: "first_frame",
    });
  }
  if (input.endImageUrl?.trim()) {
    frameImages.push({
      type: "image_url",
      image_url: { url: input.endImageUrl.trim() },
      frame_type: "last_frame",
    });
  }

  const refs: OpenRouterVideoInputReference[] = (input.referenceImageUrls || [])
    .filter((url): url is string => Boolean(url && url.trim()))
    .map((url) => ({
      type: "image_url" as const,
      image_url: { url: url.trim() },
    }));
  if (input.audioUrl?.trim()) {
    refs.push({
      type: "audio_url",
      audio_url: { url: input.audioUrl.trim() },
    });
  }
  if (input.videoUrl?.trim()) {
    refs.push({
      type: "video_url",
      video_url: { url: input.videoUrl.trim() },
    });
  }
  // HeyGen Video 1 image-to-video rejects first_frame next to any input_references.
  if (model === OPENROUTER_HEYGEN_VIDEO_1_MODEL && frameImages.length > 0 && refs.length > 0) {
    refs.unshift(
      ...frameImages.map((frame): OpenRouterVideoInputReference => ({
        type: "image_url",
        image_url: frame.image_url,
      })),
    );
    frameImages.length = 0;
  }

  const body: OpenRouterClipVideoRequestBody = {
    model,
    prompt: capOpenRouterVideoPrompt((input.prompt || "").trim()),
    aspect_ratio: openRouterAccountVideoAspect(catalogModel, input.aspectRatio, provider) ?? input.aspectRatio,
    ...(duration !== undefined ? { duration } : {}),
    resolution,
    // Models whose snapshot sets generate_audio to false reject the flag.
    ...(/^(tbc\/mischief-1|black-forest-labs\/flux-video-(?:edit|upscale)|minimax\/hailuo-(?:3-max|2\.3)|runway\/(?:aleph-2|gen-4\.5))$/.test(
      model,
    )
      ? {}
      : { generate_audio: true as const }),
    ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
    ...(frameImages.length > 0 ? { frame_images: frameImages } : {}),
    ...(refs.length > 0 ? { input_references: refs } : {}),
  };
  // FLUX edits preserve source geometry and length, including for legacy node settings.
  if (model === "black-forest-labs/flux-video-edit") {
    delete body.duration;
    delete body.aspect_ratio;
    delete body.resolution;
  }
  // Validate Seed input modes before dispatch and expose the provider's adaptive frame ratio.
  return provider === "argolink" && argolinkSeedModel(model)
    ? argolinkSeedVideoBody(body as unknown as Record<string, unknown>) as unknown as OpenRouterClipVideoRequestBody
    : body;
}

// Submits a Canvas video job to OpenRouter /api/v1/videos with flexible optional inputs.
export async function submitOpenRouterCanvasVideo(
  input: OpenRouterCanvasVideoInput,
  options?: FetchOptions & { callbackUrl?: string | null },
): Promise<GenerationSubmitResult> {
  let seedFallback = false;
  if (argolinkSeedModel(input.model)) {
    try { return await submitArgolinkSeedVideo(openRouterCanvasVideoBody(input) as unknown as Record<string, unknown>, options?.fetch); }
    catch (error) {
      const model = sharedSeedOpenRouterModel(input.model, "video");
      if (!model || !hasOpenRouterKey() || !canFallbackFromArgolink(error)) throw error;
      input = { ...input, model };
      seedFallback = true;
    }
  }
  assertOpenRouterMediaPricing(input.model || OPENROUTER_WAN_3_VIDEO_MODEL, "video");
  const key = assertOpenRouterKey();
  const fetchFn = options?.fetch ?? fetch;
  const callbackUrl =
    options && "callbackUrl" in options
      ? options.callbackUrl || undefined
      : input.callbackUrl;
  const reqBody = openRouterCanvasVideoBody({ ...input, callbackUrl }, seedFallback ? "openrouter" : "argolink");

  if (isOpenRouterHeyGenAvatarModel(reqBody.model) && input.recordAvatarRequest) {
    // Keep only non-sensitive diagnostics, never prompt text, media URLs or callback credentials.
    const source = input.prompt?.trim();
    await input.recordAvatarRequest({
      model: reqBody.model, resolution: reqBody.resolution,
      ...(reqBody.aspect_ratio && { aspect_ratio: reqBody.aspect_ratio }),
      ...(reqBody.expressiveness && { expressiveness: reqBody.expressiveness }),
      ...(reqBody.motion_expressiveness && { motion_expressiveness: reqBody.motion_expressiveness }),
      promptLength: reqBody.prompt.length, usedDefaultPrompt: !source,
      promptMatchesInput: reqBody.prompt === source,
      ...(reqBody.motion_prompt && { motionPromptMatchesInput: reqBody.motion_prompt === source }),
    });
  }

  const response = await fetchFn(OPENROUTER_VIDEOS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(reqBody),
  });

  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(
      openRouterError(body) || `OpenRouter 影片產生送出失敗（${response.status}）`,
    );
  }
  if (typeof body.id !== "string" || !body.id) {
    throw new Error(openRouterError(body) || "OpenRouter 未回傳影片任務 id");
  }
  return resultFromVideoJob(body, undefined, input.model);
}
