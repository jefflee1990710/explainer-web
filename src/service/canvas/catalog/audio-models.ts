// Prompt-only audio generators. Duration metadata describes output limits, not UI controls.
import type { CanvasModelSpec } from "@/model/canvas-model";
import { audioOutput, promptPort } from "@/service/canvas/catalog/ports";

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
    // Supplier $0.10/request; this catalog stores the user price.
    basePriceUsd: 0.15,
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
    // Supplier $0.08/request.
    basePriceUsd: 0.12,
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
    // Supplier $0.04/request.
    basePriceUsd: 0.06,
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
    // Reserve 120s × $0.003; settle ceil(original_duration) after generation.
    // Supplier cost is $0.002 per billed output second.
    basePriceUsd: 0.36,
    maxDurationSeconds: 120,
    agentHint: "Generate speech, sound effects or music from a text prompt of at most 3000 characters. Guide the sound and desired length in the prompt; output is up to 120 seconds, with no exact duration control. Prompt input only; no image or reference audio inputs. Reserve $0.36 initially; final user cost is $0.003 per rounded-up original output second, with the unused reservation refunded.",
  },
];
