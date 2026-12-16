import type { FfmpegParamField, Opt } from "./ffmpeg-param-field-table";

type Field = FfmpegParamField;
function number(key: string, zh: string, en: string, def: number, min = 0, max = 100, step = 1): Field {
  return { key, zh, en, kind: "number", def, min, max, step };
}
function select(key: string, zh: string, en: string, options: readonly Opt[]): Field {
  return { key, zh, en, kind: "select", options, def: options[0][0], wide: true };
}
const start = number("ffmpegStartSec", "開始（秒）", "Start (s)", 0, 0, 36000, 0.1);
const end = number("ffmpegEndSec", "結束（秒，0＝到尾）", "End (s, 0 = end)", 0, 0, 36000, 0.1);
const moving = (p: Record<string, unknown>) => p.ffmpegMove === true;
const region: Field[] = [
  number("ffmpegXPct", "中心 X (%)", "Center X (%)", 50), number("ffmpegYPct", "中心 Y (%)", "Center Y (%)", 50),
  number("ffmpegWidthPct", "寬度 (%)", "Width (%)", 30, 1), number("ffmpegHeightPct", "高度 (%)", "Height (%)", 20, 1),
  { key: "ffmpegMove", zh: "移動至終點（需設定結束時間）", en: "Move to end position (set end time)", kind: "check", def: false, wide: true },
  { ...number("ffmpegEndXPct", "終點 X (%)", "End X (%)", 75), show: moving },
  { ...number("ffmpegEndYPct", "終點 Y (%)", "End Y (%)", 50), show: moving }, start, end,
];
const spotlight = (p: Record<string, unknown>) => (p.ffmpegCalloutStyle ?? "spotlight") === "spotlight";

export const VISUAL_FIELDS: Record<string, readonly Field[]> = {
  "ffmpeg:motion": [
    select("ffmpegMotionPreset", "鏡頭動作", "Motion", [
      ["punch", "快速推近再拉回", "Punch zoom"], ["zoom-in", "推近", "Zoom in"], ["zoom-out", "拉遠", "Zoom out"],
      ["pan-left", "向左", "Pan left"], ["pan-right", "向右", "Pan right"], ["pan-up", "向上", "Pan up"], ["pan-down", "向下", "Pan down"],
    ]),
    { ...number("ffmpegZoomPct", "放大比例 (%)", "Zoom (%)", 130, 100, 200), wide: true },
    { ...number("ffmpegXPct", "錨點 X (%)", "Anchor X (%)", 50), show: p => !["pan-left", "pan-right"].includes(String(p.ffmpegMotionPreset)) },
    { ...number("ffmpegYPct", "錨點 Y (%)", "Anchor Y (%)", 50), show: p => !["pan-up", "pan-down"].includes(String(p.ffmpegMotionPreset)) },
    start, { ...end, zh: "結束（秒，0＝自動）", en: "End (s, 0 = auto)" },
  ],
  "ffmpeg:callout": [
    select("ffmpegCalloutStyle", "標記樣式", "Callout", [
      ["spotlight", "聚光燈", "Spotlight"], ["box", "方框", "Box"], ["arrow", "向右箭頭", "Right arrow"], ["underline", "底線", "Underline"],
    ]),
    { ...select("ffmpegCalloutColor", "顏色", "Color", [
      ["yellow", "黃色", "Yellow"], ["white", "白色", "White"], ["red", "紅色", "Red"], ["lime", "亮綠", "Lime"], ["cyan", "青色", "Cyan"],
    ]), show: p => !spotlight(p) },
    { ...number("ffmpegStrokePx", "線寬 (px)", "Stroke (px)", 4, 1, 32), show: p => !spotlight(p) && p.ffmpegCalloutStyle !== "arrow" },
    { ...number("ffmpegDimPct", "背景變暗 (%)", "Dim (%)", 60), show: spotlight }, ...region,
  ],
  "ffmpeg:blur": [
    select("ffmpegBlurMode", "遮蔽方式", "Effect", [["blur", "模糊", "Blur"], ["mosaic", "馬賽克", "Mosaic"]]),
    number("ffmpegBlurStrength", "強度 (px)", "Strength (px)", 16, 2), ...region,
  ],
};
