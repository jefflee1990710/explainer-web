"use client";

import { useId } from "react";
import type { CanvasNodeData } from "@/model/canvas";

type Mode = NonNullable<CanvasNodeData["videoPromptMode"]>;
const modes = ["raw", "enhance", "cinematic", "director"] as const;

const copy = {
  en: {
    raw: ["Raw", "Use your prompt as written."],
    enhance: ["Enhance", "Clarify the action and add visual detail."],
    cinematic: ["Cinematic", "Add camera movement, framing and lighting."],
    director: ["Director", "Plan the action, pacing and camera cues over time."],
  },
  zh: {
    raw: ["原文", "直接使用原始提示詞。"],
    enhance: ["增強", "讓動作更明確，補充畫面細節。"],
    cinematic: ["電影感", "加入運鏡、構圖與光影描述。"],
    director: ["導演", "按時間安排動作、節奏與運鏡。"],
  },
};

// Keep the saved prompt intact. Only the selected mode changes on the card.
export function VideoPromptModeField({ value = "raw", isZh, disabled, onChange }: {
  value?: Mode;
  isZh: boolean;
  disabled: boolean;
  onChange: (mode: Mode) => void;
}) {
  const hintId = useId();
  const labels = isZh ? copy.zh : copy.en;
  return (
    <div className="space-y-1">
      <label className="flex items-center justify-between gap-2 text-[10.5px] font-medium text-white/55">
        {isZh ? "提示詞模式" : "Prompt mode"}
        <select
          className="nodrag nopan max-w-[205px] flex-1 cursor-pointer rounded-[8px] border border-white/10 bg-[#0b0e14] px-2 py-1 text-[11px] text-white/90 focus:border-[#c6f24b]/60 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          value={value}
          disabled={disabled}
          aria-describedby={hintId}
          onChange={(event) => onChange(event.currentTarget.value as Mode)}
        >
          {modes.map(mode => <option key={mode} value={mode}>{labels[mode][0]}</option>)}
        </select>
      </label>
      <p id={hintId} className="text-[10px] leading-snug text-white/55">
        {labels[value][1]}
        {value !== "raw" && (isZh
          ? "執行時會自動分析已連接的首幀，並保留原始提示詞。"
          : " On run, AI automatically analyzes any connected first frame and keeps your original prompt intact.")}
      </p>
    </div>
  );
}
