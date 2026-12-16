import type { FfmpegParamField } from "./ffmpeg-param-field-table";

export const PLAYBACK_FIELDS: Record<string, readonly FfmpegParamField[]> = {
  "ffmpeg:audio-enhance": [
    {
      key: "ffmpegVoicePreset", zh: "人聲風格", en: "Voice preset", kind: "select", wide: true, def: "natural",
      options: [["natural", "自然", "Natural"], ["clear", "清晰對白", "Clear speech"], ["podcast", "播客", "Podcast"]],
    },
  ],
  "ffmpeg:loop": [
    {
      key: "ffmpegLoopMode", zh: "播放方式", en: "Playback", kind: "select", wide: true, def: "repeat",
      options: [["repeat", "指定次數", "Repeat"], ["target", "指定時長", "Target duration"], ["boomerang", "正播後倒播", "Boomerang"]],
    },
    {
      key: "ffmpegLoopCount", zh: "總播放次數", en: "Total plays", kind: "number", wide: true, def: 2, min: 1, max: 20, step: 1,
      show: (p) => (p.ffmpegLoopMode ?? "repeat") === "repeat",
    },
    {
      key: "ffmpegLoopTargetSec", zh: "目標秒數（最多 20 次）", en: "Duration (s, max 20 plays)", kind: "number", wide: true, def: 10, min: 0.1, max: 600, step: 0.1,
      show: (p) => p.ffmpegLoopMode === "target",
    },
  ],
};
