import type { SequenceEffect } from '@/model/canvas-sequence';
import { buildVideoCodecArgs } from "@/service/ffmpeg/video-encoder";
import type { CanvasFfmpegLocalInputs } from "./ffmpeg-ops";
import { boolParam, clamp, numParam, strParam } from "./ffmpeg-params";

type Params = Record<string, unknown>;
const pct = (p: Params, key: string, fallback = 50, min = 0) => clamp(numParam(p, key, fallback), min, 100) / 100;

function motion(p: Params, start: number, end: number, enable: string) {
  const preset = strParam(p, "ffmpegMotionPreset", "punch");
  const amount = (clamp(numParam(p, "ffmpegZoomPct", 130), 100, 200) - 100) / 100;
  const duration = end ? end - start : preset === "punch" ? 1 : 3;
  const progress = `clip((t-${start})/${duration},0,1)`;
  const ease = `(0.5-0.5*cos(PI*${progress}))`;
  let zoom = `(1+${amount})`;
  let x = String(pct(p, "ffmpegXPct"));
  let y = String(pct(p, "ffmpegYPct"));
  switch (preset) {
    case "pan-left": x = `(1-${ease})`; break;
    case "pan-right": x = ease; break;
    case "pan-up": y = `(1-${ease})`; break;
    case "pan-down": y = ease; break;
    case "zoom-in": zoom = `(1+${amount}*${ease})`; break;
    case "zoom-out": zoom = `(1+${amount}*(1-${ease}))`; break;
    default: zoom = `(1+${amount}*min(1,min(5*${progress},5*(1-${progress}))))`;
  }
  // A fixed-size base retains the original frame size and time base at every scale.
  return `[0:v]split[base][copy];[copy]scale=w='2*round(iw*${zoom}/2)':h='2*round(ih*${zoom}/2)':eval=frame[zoom];` +
    `[base][zoom]overlay=x='(W-w)*${x}':y='(H-h)*${y}':enable='${enable}'[out]`;
}

function decoration(p: Params, style: string) {
  const raw = strParam(p, "ffmpegCalloutColor", "yellow");
  const color = ["white", "red", "lime", "cyan"].includes(raw) ? raw : "yellow";
  const stroke = Math.round(clamp(numParam(p, "ffmpegStrokePx", 4), 1, 32));
  if (style === "underline") return `drawbox=y='max(0,ih-${stroke})':h=${stroke}:c=${color}:t=fill`;
  if (style === "arrow") {
    // A normalized alpha mask keeps the arrowhead proportional to the chosen region.
    const mask = "if(lt(X/W,0.6),lt(abs(Y/H-0.5),0.13),lte(abs(Y/H-0.5),1.25*(1-X/W)))";
    return `drawbox=c=${color}:t=fill,format=yuva420p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='255*${mask}'`;
  }
  return `drawbox=c=${color}:t=${stroke}`;
}

function region(p: Params, blur: boolean, start: number, end: number, enable: string) {
  const move = boolParam(p, "ffmpegMove");
  if (move && !end) throw new Error("Set an end time for a moving region.");
  function axis(key: "X" | "Y", size: string, patch: string) {
    const from = pct(p, `ffmpeg${key}Pct`);
    const to = pct(p, `ffmpegEnd${key}Pct`, key === "X" ? 75 : 50);
    const center = move ? `(${from}+(${to - from})*clip((t-${start})/${end - start},0,1))` : from;
    return `2*floor(clip(${size}*${center}-${patch}/2,0,${size}-${patch})/2)`;
  }
  // Crop and composite use identical even coordinates so moving YUV patches stay aligned.
  const w = `max(2,2*ceil(iw*${pct(p, "ffmpegWidthPct", 30, 1)}/2))`;
  const h = `max(2,2*ceil(ih*${pct(p, "ffmpegHeightPct", 20, 1)}/2))`;
  const crop = `crop=w='${w}':h='${h}':x='${axis("X", "iw", "ow")}':y='${axis("Y", "ih", "oh")}'`;
  const overlay = `overlay=x='${axis("X", "W", "w")}':y='${axis("Y", "H", "h")}':enable='${enable}'`;
  const style = strParam(p, "ffmpegCalloutStyle", "spotlight");
  let base = "null";
  let effect = "null";
  if (blur) {
    const strength = Math.round(clamp(numParam(p, "ffmpegBlurStrength", 16), 2, 100));
    effect = strParam(p, "ffmpegBlurMode", "blur") === "mosaic"
      ? `pixelize=w=${strength}:h=${strength}` : `gblur=sigma=${strength}`;
  } else if (style === "spotlight") {
    base = `drawbox=c=black@${pct(p, "ffmpegDimPct", 60)}:t=fill:enable='${enable}'`;
  } else {
    effect = decoration(p, style);
  }
  return `[0:v]split[main][copy];[main]${base}[base];[copy]${crop},${effect}[patch];[base][patch]${overlay}[out]`;
}

export function buildVisualArgs(modelId: string, snapshot: Params, local: CanvasFfmpegLocalInputs, outputFile: string): string[] | null {
  if (!["ffmpeg:motion", "ffmpeg:callout", "ffmpeg:blur"].includes(modelId)) return null;
  const video = local.videoFiles[0];
  if (!video) throw new Error("Connect a video input.");
  const graph = visualGraph(modelId, snapshot);
  return ["-y", "-i", video, "-filter_complex", graph, "-map", "[out]", "-map", "0:a:0?",
    ...buildVideoCodecArgs({ pixFmt: "yuv420p" }), "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", outputFile];
}

function visualGraph(modelId: string, snapshot: Params) {
  const start = clamp(numParam(snapshot, "ffmpegStartSec", 0), 0, 36000);
  const end = clamp(numParam(snapshot, "ffmpegEndSec", 0), 0, 36000);
  if (end && end <= start) throw new Error("End time must be after start time.");
  const enable = `gte(t,${start})` + (end ? `*lt(t,${end})` : "");
  return modelId === "ffmpeg:motion" ? motion(snapshot, start, end, enable)
    : region(snapshot, modelId === "ffmpeg:blur", start, end, enable);
}

// Namespace all internal pads when embedding a standalone filter in a Sequence.
export function sequenceVisualGraph(effect: SequenceEffect, input: string, prefix: string) {
  const graph = visualGraph(`ffmpeg:${effect.kind}`, {
    ffmpegStartSec: effect.startSec, ffmpegEndSec: effect.endSec,
    ffmpegXPct: effect.xPct, ffmpegYPct: effect.yPct, ffmpegZoomPct: effect.zoomPct,
    ffmpegWidthPct: effect.widthPct, ffmpegHeightPct: effect.heightPct,
    ffmpegCalloutStyle: effect.kind === 'spotlight' ? 'spotlight' : 'box',
  });
  return graph.replace(/\[([^\]]+)\]/g, (_, pad) => `[${pad === '0:v' ? input : prefix + pad}]`);
}
