"use client";

import { useRef } from "react";
import type { StarterTask } from "./workspace/smart-connection";

const tasks = [
  ["poster", "設計海報", "Create a poster"],
  ["edit", "編輯現有素材", "Edit existing media"],
  ["image", "生成圖片", "Generate an image"],
  ["video", "製作影片", "Create a video"],
  ["character", "建立角色", "Create a character"],
  ["ad", "製作廣告", "Make an ad"],
] as const;

import type { CanvasStarterTemplateId } from "@/service/canvas/core/templates";

// Saved graph nodes omit upload placeholders, which are still cards on screen.
// The welcome uses the live node count so any card, including a failed upload, hides it.
export function showEmptyCanvasWelcome(nodeCount: number): boolean {
  return nodeCount === 0;
}

export function CanvasEmptyWelcome({
  nodeCount,
  isZh,
  onApplyTemplate,
  onStart,
  onUpload,
}: {
  nodeCount: number;
  isZh: boolean;
  onApplyTemplate: (templateId: CanvasStarterTemplateId) => void;
  onStart: (task: Exclude<StarterTask, "edit">) => void;
  onUpload: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  if (!showEmptyCanvasWelcome(nodeCount)) return null;

  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
      <div className="pointer-events-auto max-h-full w-full max-w-md overflow-auto rounded-2xl border border-white/10 bg-[#12161f]/90 p-6 text-center shadow-2xl backdrop-blur-md">
        <h2 className="text-base font-bold text-white">
          {isZh ? "想創作什麼？" : "What would you like to create?"}
        </h2>
        <input
          ref={input}
          hidden
          type="file"
          accept="image/*,video/*,audio/*"
          multiple
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length) onUpload(files);
            e.target.value = "";
          }}
        />
        <div className="my-4 grid grid-cols-2 gap-2">
          {tasks.map(([id, zh, en]) => (
            <button
              type="button"
              key={id}
              onClick={() => (id === "edit" ? input.current?.click() : onStart(id))}
              className="cursor-pointer rounded-xl border border-white/10 bg-white/5 px-2 py-3 text-xs font-semibold text-white transition hover:border-[#c6f24b]/60 hover:text-[#c6f24b]"
            >
              {isZh ? zh : en}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-white/60">
          {isZh
            ? "把電腦上的圖片／影片直接拖到畫布、從左側點擊或拖入模型，連線後即可單節點或一鍵 Run Flow 生成。"
            : "Drop local images/videos onto the canvas, click or drag a model from the left panel, wire ports together, and click Run."}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => onApplyTemplate("talking-head")}
            className="cursor-pointer rounded-[10px] bg-[#c6f24b] px-3.5 py-2 text-xs font-bold text-[#11141b] transition hover:brightness-105"
          >
            {isZh ? "套用：口播導演" : "Try: Talking Head Director"}
          </button>
          <button
            type="button"
            onClick={() => onApplyTemplate("explainer")}
            className="cursor-pointer rounded-[10px] border border-white/12 bg-white/6 px-3.5 py-2 text-xs font-semibold text-white/90 transition hover:bg-white/12"
          >
            {isZh ? "套用：Explainer 解說片" : "Try: AI Explainer"}
          </button>
          <button
            type="button"
            onClick={() => onApplyTemplate("text-image-video")}
            className="cursor-pointer rounded-[10px] border border-white/12 bg-white/6 px-3.5 py-2 text-xs font-semibold text-white/90 transition hover:bg-white/12"
          >
            {isZh ? "套用：文生圖 → 圖生影片" : "Try: Text → Image → Video"}
          </button>
        </div>
      </div>
    </div>
  );
}
