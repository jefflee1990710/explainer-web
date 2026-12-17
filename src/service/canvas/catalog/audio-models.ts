// Prompt-only audio generators. Duration metadata describes output limits, not UI controls.
import type { CanvasModelSpec } from "@/model/canvas-model";
import { audioOutput, promptPort } from "@/service/canvas/catalog/ports";

import { MODEL_MARKUP } from "@/service/billing/pricing-policy";
import { mulUsd } from "@/service/billing/usd";

export const SEED_AUDIO_MAX_SECONDS = 120;
export const SEED_AUDIO_USD_PER_SECOND = mulUsd(0.002, MODEL_MARKUP);
const seedAudioHold = mulUsd(SEED_AUDIO_USD_PER_SECOND, SEED_AUDIO_MAX_SECONDS);

const AUDIO_DEFAULTS = {
  category: "audio",
  presets: ["audio"],
  defaultPresetId: "audio",
  supportsDuration: false,
  supportsAspectRatio: false,
  supportsResolution: false,
  available: true,
} satisfies Partial<CanvasModelSpec>;

export const AUDIO_STATIC_MODELS: CanvasModelSpec[] = [
  {
    ...AUDIO_DEFAULTS,
    id: "google:lyria-4",
    provider: "google",
    providerModelId: "lyria-4",
    name: "Lyria 4",
    inputs: [promptPort(true)],
    output: audioOutput(),
    basePriceUsd: mulUsd(0.10, MODEL_MARKUP),
    minDurationSeconds: 45,
    maxDurationSeconds: 300,
    agentHint: "Generate music from a text prompt. Describe genre, mood, instruments and desired length in the prompt; output is approximately 45-300 seconds, with no exact duration control. Prompt input only; no image or reference audio inputs.",
  },
  {
    ...AUDIO_DEFAULTS,
    id: "google:lyria-3.5",
    provider: "google",
    providerModelId: "lyria-3.5",
    name: "Lyria 3.5",
    inputs: [promptPort(true)],
    output: audioOutput(),
    basePriceUsd: mulUsd(0.08, MODEL_MARKUP),
    maxDurationSeconds: 180,
    agentHint: "Generate music from a text prompt. Describe genre, mood, instruments and desired length in the prompt; output is up to 180 seconds, with no exact duration control. Prompt input only; no image or reference audio inputs.",
  },
  {
    ...AUDIO_DEFAULTS,
    id: "google:lyria-3-clip-preview",
    provider: "google",
    providerModelId: "lyria-3-clip-preview",
    name: "Lyria 3 Clip Preview",
    inputs: [promptPort(true)],
    output: audioOutput(),
    basePriceUsd: mulUsd(0.04, MODEL_MARKUP),
    defaultDurationSeconds: 30,
    minDurationSeconds: 30,
    maxDurationSeconds: 30,
    agentHint: "Generate a fixed 30-second music clip from a text prompt. Describe genre, mood and instruments; duration cannot be changed. Prompt input only; no image or reference audio inputs.",
  },
  {
    ...AUDIO_DEFAULTS,
    id: "argolink:seed-audio-1.0",
    provider: "argolink",
    providerModelId: "seed-audio-1.0",
    name: "Seed Audio 1.0",
    inputs: [promptPort(true)],
    output: audioOutput(),
    basePriceUsd: seedAudioHold,
    maxDurationSeconds: SEED_AUDIO_MAX_SECONDS,
    agentHint: `Generate speech, sound effects or music from a text prompt of at most 3000 characters. Guide the sound and desired length in the prompt; output is up to ${SEED_AUDIO_MAX_SECONDS} seconds, with no exact duration control. Prompt input only; no image or reference audio inputs. Reserve $${seedAudioHold} initially; final user cost is $${SEED_AUDIO_USD_PER_SECOND} per rounded-up original output second, with the unused reservation refunded.`,
  },
];
