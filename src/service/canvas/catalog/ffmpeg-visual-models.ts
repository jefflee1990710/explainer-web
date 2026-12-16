import type { CanvasModelSpec } from "@/model/canvas-model";
import { videoOutput, videoPort } from "./ports";
import { flag, num, oneOf } from "./tool-param-specs";

const timing = [num("ffmpegStartSec", 0, 36000), num("ffmpegEndSec", 0, 36000, "exclusive, 0 = through end")];
const position = [num("ffmpegXPct", 0, 100, "horizontal %, default 50"), num("ffmpegYPct", 0, 100, "vertical %, default 50")];
const region = [
  ...position, num("ffmpegWidthPct", 1, 100, "default 30"), num("ffmpegHeightPct", 1, 100, "default 20"),
  flag("ffmpegMove", "move center linearly to end position, set a nonzero end time"),
  num("ffmpegEndXPct", 0, 100, "default 75"), num("ffmpegEndYPct", 0, 100, "default 50"), ...timing,
];

function visual(id: string, name: string, agentHint: string, toolParams: CanvasModelSpec["toolParams"]): CanvasModelSpec {
  return {
    id: `ffmpeg:${id}`, providerModelId: id, name: `FFmpeg ${name}`, provider: "ffmpeg", category: "ffmpeg",
    inputs: [videoPort(true)], output: videoOutput(), presets: [id], defaultPresetId: id,
    basePriceUsd: 0, available: true, supportsAspectRatio: false, agentHint, toolParams,
  };
}

export const VISUAL_MODELS: CanvasModelSpec[] = [
  visual("motion", "Motion", "Punch in and back, zoom or pan. X/Y anchor the zoom. End 0 uses 1s punch or 3s move then holds.", [
    oneOf("ffmpegMotionPreset", ["punch", "zoom-in", "zoom-out", "pan-left", "pan-right", "pan-up", "pan-down"]),
    num("ffmpegZoomPct", 100, 200, "peak zoom, default 130"), ...position, ...timing,
  ]),
  visual("callout", "Callout", "Emphasize a region centered at X/Y with a spotlight, outline, right arrow or underline.", [
    oneOf("ffmpegCalloutStyle", ["spotlight", "box", "arrow", "underline"]),
    oneOf("ffmpegCalloutColor", ["yellow", "white", "red", "lime", "cyan"]),
    num("ffmpegStrokePx", 1, 32, "outline or underline width, default 4"),
    num("ffmpegDimPct", 0, 100, "spotlight background dimming, default 60"), ...region,
  ]),
  visual("blur", "Blur", "Blur or pixelate a rectangle centered at X/Y. Movement is manual, not object tracking.", [
    oneOf("ffmpegBlurMode", ["blur", "mosaic"]), num("ffmpegBlurStrength", 2, 100, "sigma or mosaic block pixels, default 16"), ...region,
  ]),
];
