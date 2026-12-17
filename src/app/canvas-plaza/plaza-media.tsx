"use client";

import { ImageOff } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/presentation/components/i18n-provider";

export function PlazaMedia({ kind, url, title }: { kind: "cover" | "image" | "video"; url: string; title: string }) {
  const { locale } = useI18n();
  const [failed, setFailed] = useState(false);
  const cover = kind === "cover";
  if (!url || failed) return (
    <span className="flex min-h-32 flex-col items-center justify-center gap-2 text-sm text-zinc-400">
      <ImageOff size={24} aria-hidden />
      {locale.startsWith("zh") ? "媒體暫時無法顯示" : "Media unavailable"}
    </span>
  );
  if (kind === "video") return (
    <video className="max-h-[45dvh] w-full" controls playsInline preload="metadata" aria-label={title}
      src={url} onError={() => setFailed(true)} />
  );
  // Display the selected public asset directly, without an image proxy cache.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={cover ? "" : title} loading={cover ? "lazy" : "eager"} onError={() => setFailed(true)}
      className={cover ? "size-full object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-105" : "max-h-[45dvh] w-full object-contain"} />
  );
}
