import { buildVideoCodecArgs } from "@/service/ffmpeg/video-encoder";
import type { CanvasFfmpegLocalInputs } from "./ffmpeg-ops";
import { numParam, strParam } from "./ffmpeg-params";

const audioCodec = ["-c:a", "aac", "-ar", "48000", "-b:a", "192k"];

function voiceFilter(preset: string) {
  const [cutoff, reduction, frequency, gain, ratio, lufs] = preset === "clear"
    ? [100, 12, 3200, 3, 3, -16]
    : preset === "podcast" ? [70, 10, 160, 2, 4, -16] : [75, 6, 2500, 1, 2, -18];
  return [
    `highpass=f=${cutoff}`, `afftdn=nr=${reduction}:nf=-45`,
    `equalizer=f=${frequency}:t=q:w=1:g=${gain}`,
    `acompressor=threshold=0.125:ratio=${ratio}:attack=10:release=150`,
    `loudnorm=I=${lufs}:TP=-1.5:LRA=9`,
  ].join(",");
}

export function buildPlaybackArgs(
  modelId: string,
  snapshot: Record<string, unknown>,
  local: CanvasFfmpegLocalInputs,
  outputFile: string,
): string[] | null {
  if (modelId !== "ffmpeg:audio-enhance" && modelId !== "ffmpeg:loop") return null;
  const file = local.videoFiles[0];
  if (!file) throw new Error("請提供影片");
  const audio = local.hasAudioByVideo[0];
  const output = ["-movflags", "+faststart", outputFile];
  if (modelId === "ffmpeg:audio-enhance") {
    if (!audio) throw new Error("人聲增強需要含音軌的影片");
    return ["-y", "-i", file, "-map", "0:v:0", "-map", "0:a:0", "-c:v", "copy",
      "-af", voiceFilter(strParam(snapshot, "ffmpegVoicePreset", "natural")), ...audioCodec, ...output];
  }

  const duration = local.durationsSec?.[0] ?? 0;
  if (!Number.isFinite(duration) || duration < 0.01) throw new Error("無法讀取影片長度");
  const mode = strParam(snapshot, "ffmpegLoopMode", "repeat");
  const reverse = mode === "boomerang";
  const target = numParam(snapshot, "ffmpegLoopTargetSec", 10);
  const count = mode === "target" ? Math.ceil(target / duration - 1e-9)
    : reverse ? 2 : numParam(snapshot, "ffmpegLoopCount", 2);
  const seconds = mode === "target" ? target : duration * count;
  if (!Number.isInteger(count) || count < 1 || count > 20 || seconds > 600 || (mode === "target" && seconds < 0.1)) {
    throw new Error("循環最多播放 20 次，輸出不可超過 600 秒");
  }
  if (reverse) {
    // reverse holds the entire clip. Bound decoded yuv420p at 30 fps to ~450 MiB.
    const { targetWidth: w = 0, targetHeight: h = 0 } = local;
    if (!(w > 0 && h > 0 && duration <= 15 && w * h * Math.ceil(duration * 30) <= 310_000_000)) {
      throw new Error("倒播需要已知尺寸且不超過 15 秒的影片，請縮短片段或降低解像度");
    }
  }

  // Give each play an independent decoder so concat can pull on demand. Pad short
  // soundtracks before reversing to keep silence on the correct side of the cut.
  const inputs: string[] = ["-y"];
  const filters: string[] = [];
  const segments: string[] = [];
  for (let i = 0; i < count; i++) {
    const backwards = reverse && i === 1;
    inputs.push("-threads", "1", "-i", file);
    const length = duration.toFixed(6);
    const video = reverse ? "fps=30,format=yuv420p," : "";
    filters.push(`[${i}:v:0]${video}tpad=stop_mode=clone:stop_duration=${length},trim=duration=${length},${backwards ? "reverse," : ""}setpts=PTS-STARTPTS[v${i}]`);
    segments.push(`[v${i}]`);
    if (audio) {
      filters.push(`[${i}:a:0]aresample=48000:async=1:first_pts=0,apad,atrim=duration=${length},${backwards ? "areverse," : ""}asetpts=N/SR/TB[a${i}]`);
      segments.push(`[a${i}]`);
    }
  }
  filters.push(`${segments.join("")}concat=n=${count}:v=1:a=${audio ? 1 : 0}[v]${audio ? "[a]" : ""}`);
  return [...inputs, "-filter_complex", filters.join(";"), "-map", "[v]",
    ...(audio ? ["-map", "[a]", ...audioCodec] : ["-an"]), "-t", seconds.toFixed(6),
    ...buildVideoCodecArgs({ pixFmt: "yuv420p" }), ...output];
}
