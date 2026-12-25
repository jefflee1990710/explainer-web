"use client";

import { useState } from "react";
import type { BlogLocale } from "@/model/blog-post";

const labels = {
  en: ["Copy prompt", "Copied", "Select the text and copy manually"],
  "zh-Hant": ["複製提示詞", "已複製", "請選取文字手動複製"],
  "zh-Hans": ["复制提示词", "已复制", "请选择文字手动复制"],
};

// Preserve line breaks so timed video prompts paste exactly as published.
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
      <button type="button" onClick={copy} aria-live="polite" className="mb-3 cursor-pointer rounded-full bg-[#c6f24b] px-4 py-2 text-sm font-semibold text-black hover:brightness-110">
        {labels[locale][status]}
      </button>
      <pre className="whitespace-pre-wrap break-words font-mono text-sm text-zinc-100"><code>{text}</code></pre>
    </div>
  );
}
