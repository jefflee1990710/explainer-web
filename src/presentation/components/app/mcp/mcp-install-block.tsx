"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/presentation/components/i18n-provider";

export function CopyButton({
  text,
  label,
  primary = false,
}: {
  text: string;
  label?: string;
  primary?: boolean;
}) {
  const { locale } = useI18n();
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const tr = (tw: string, cn: string, en: string) =>
    locale === "zh-Hant" ? tw : locale === "zh-Hans" ? cn : en;
  useEffect(() => {
    if (status === "idle") return;
    const timer = setTimeout(() => setStatus("idle"), status === "copied" ? 2200 : 7000);
    return () => clearTimeout(timer);
  }, [status]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }
  const Icon = status === "copied" ? Check : Copy;
  return (
    <div className="min-w-0" aria-live="polite">
      <button
        type="button"
        onClick={copy}
        className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${primary ? "w-full bg-lime text-accent-ink hover:bg-paper focus-visible:outline-lime sm:w-auto" : "border border-accent-ink/20 text-foreground hover:bg-accent-ink/5"}`}
      >
        <Icon size={17} aria-hidden="true" />
        {status === "copied" ? tr("已複製", "已复制", "Copied") : (label ?? tr("複製", "复制", "Copy"))}
      </button>
      {status === "failed" && (
        <p className="mt-2 max-w-60 text-sm">
          {tr(
            "無法複製，請選取文字手動複製。",
            "无法复制，请选中文字手动复制。",
            "Clipboard unavailable. Select the text and copy it manually.",
          )}
        </p>
      )}
    </div>
  );
}

export function McpInstallBlock({ title, code }: { title: string; code: string }) {
  return (
    <div className="mt-5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{title}</p>
        <CopyButton key={code} text={code} />
      </div>
      <pre
        tabIndex={0}
        className="mt-2 overflow-x-auto rounded-2xl bg-accent-ink/5 p-4 text-xs leading-relaxed"
      >
        {code}
      </pre>
    </div>
  );
}
