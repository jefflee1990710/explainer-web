"use client";

import { useState } from "react";
import type { BlogLocale } from "@/model/blog-post";

const labels = {
  en: ["Copy prompt", "Copied", "Select the text and copy manually"],
  "zh-Hant": ["複製提示詞", "已複製", "請選取文字手動複製"],
  "zh-Hans": ["复制提示词", "已复制", "请选择文字手动复制"],
};

const previewLabels = {
  en: "View full prompt",
  "zh-Hant": "查看完整提示詞",
  "zh-Hans": "查看完整提示词",
};

// Keep long prompts collapsed; copying always preserves the full original text.
export function BlogPrompt({ text, locale }: { text: string; locale: BlogLocale }) {
  const [status, setStatus] = useState(0);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus(1);
    } catch {
      setStatus(2);
    }
  }
  return (
    <div className="rounded-xl border border-white/10 bg-[#131722] p-4">
      <button type="button" onClick={copy} aria-live="polite" className="cursor-pointer rounded-full bg-[#c6f24b] px-4 py-2 text-sm font-semibold text-black hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#c6f24b]">
        {labels[locale][status]}
      </button>
      <details open={status === 2 ? true : undefined} className="mt-3">
        <summary className="w-fit cursor-pointer rounded text-sm text-zinc-400 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#c6f24b]">{previewLabels[locale]}</summary>
        <pre tabIndex={0} className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-sm text-zinc-100"><code>{text}</code></pre>
      </details>
    </div>
  );
}
