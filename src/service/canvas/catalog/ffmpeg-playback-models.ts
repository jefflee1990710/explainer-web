import type { CanvasModelSpec } from "@/model/canvas-model";
import { videoOutput, videoPort } from "./ports";
import { num, oneOf } from "./tool-param-specs";

const base = {
  provider: "ffmpeg" as const,
  category: "ffmpeg" as const,
  basePriceUsd: 0,
  supportsAspectRatio: false,
  available: true,
};

export const PLAYBACK_MODELS: CanvasModelSpec[] = [
  {
    ...base,
    id: "ffmpeg:audio-enhance",
    providerModelId: "audio-enhance",
    name: "FFmpeg Audio Enhance",
    inputs: [videoPort(true)],
    output: videoOutput(),
    presets: ["audio-enhance"],
    defaultPresetId: "audio-enhance",
    agentHint: "Enhances an existing video soundtrack with voice denoising, EQ, compression and loudness normalization. Requires audio.",
    toolParams: [oneOf("ffmpegVoicePreset", ["natural", "clear", "podcast"], "Natural (default), clearer speech or fuller podcast voice")],
  },
  {
    ...base,
    id: "ffmpeg:loop",
    providerModelId: "loop",
    name: "FFmpeg Loop",
    inputs: [videoPort(true)],
    output: videoOutput(),
    presets: ["loop"],
    defaultPresetId: "loop",
    agentHint: "Repeat a video with audio, fill a target duration, or play forward then backward once. Max 600s output. Boomerang buffers up to 15s (less at high resolutions).",
    toolParams: [
      oneOf("ffmpegLoopMode", ["repeat", "target", "boomerang"], "Defaults to repeat"),
      num("ffmpegLoopCount", 1, 20, "Repeat only: total plays including the original, integer, default 2"),
      num("ffmpegLoopTargetSec", 0.1, 600, "Target only: final seconds, default 10, up to 20 plays"),
    ],
  },
];
