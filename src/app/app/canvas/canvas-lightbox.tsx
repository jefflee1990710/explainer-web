"use client";

import { canvasMetrics } from './workspace/local-metrics';

// Full-screen lightbox modal for inspecting and downloading canvas node images/videos.

import { useEffect, useRef, useState } from "react";
import { LightboxInspector } from "./lightbox-inspector";
import dynamic from "next/dynamic";
import { Download, Layers, X } from "lucide-react";
import type { ComposerProps } from "./image-composer";

const ImageComposer = dynamic(() => import("./image-composer").then((m) => m.ImageComposer), {
  ssr: false,
});
import { CanvasDownloadButton } from "@/app/app/canvas/canvas-download-button";
import type { CanvasLightboxItem } from "@/app/app/canvas/nodes/port-colors";

export function CanvasLightbox({
  item,
  projectTitle,
  projectId,
  onUploadFiles,
  onExportBrand,
  onClose,
}: {
  item: CanvasLightboxItem | null;
  projectTitle: string;
  projectId?: string;
  onUploadFiles?: ComposerProps["onUploadFiles"];
  onExportBrand?: ComposerProps["onExportBrand"];
  onClose: () => void;
}) {
  const [editing, setEditing] = useState<CanvasLightboxItem | null>(null);
  const preview = useRef<HTMLDivElement>(null);
  const composing = item && editing === item;
  useEffect(() => {
    if (!item || composing) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [item, onClose, composing]);

  if (!item) return null;
  if (composing)
    return (
      <ImageComposer
        url={item.url}
        projectId={projectId ?? projectTitle}
        onUploadFiles={onUploadFiles}
        onExportBrand={onExportBrand}
        onClose={() => setEditing(null)}
      />
    );

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[90vh] max-w-[90vw] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#10141c] shadow-2xl"
      >
        <div className="flex items-center justify-between gap-4 border-b border-white/10 px-4 py-2.5">
          <span className="truncate text-sm font-semibold text-white">
            {item.title ||
              (item.kind === "video"
                ? "Video Preview"
                : item.kind === "audio"
                  ? "Audio Preview"
                  : "Image Preview")}
          </span>
          <div className="flex items-center gap-2">
            {item.kind === "image" && (
              <button
                type="button"
                onClick={() => setEditing(item)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#c6f24b] px-2.5 py-1 text-xs font-semibold text-black"
              >
                <Layers className="size-3.5" /> Compose
              </button>
            )}
            <CanvasDownloadButton
              url={item.url}
              project={projectTitle}
              title={item.title}
              kind={item.kind}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/8 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-white/15"
            >
              <Download className="h-3.5 w-3.5" />
              Download
            </CanvasDownloadButton>
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-lg p-1.5 text-white/60 transition hover:bg-white/10 hover:text-white"
              aria-label="Close preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div ref={preview} className="flex min-h-0 flex-col items-center justify-center bg-black/60 p-3 [&>img]:min-h-0 [&>video]:min-h-0 [&>video]:object-contain"
          onLoadCapture={() => canvasMetrics.event('preview')}
          onLoadedDataCapture={() => canvasMetrics.event('preview')}>
          {item.kind === "video" ? (
            <video src={item.url} controls autoPlay className="max-h-[78vh] max-w-[85vw] rounded-lg" />
          ) : item.kind === "audio" ? (
            <div className="w-[420px] max-w-[85vw] rounded-xl border border-amber-400/25 bg-[#141821] p-6">
              <audio src={item.url} controls autoPlay className="w-full" />
            </div>
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={item.url}
              alt={item.title || "Preview"}
              className="max-h-[78vh] max-w-[85vw] rounded-lg object-contain"
            />
          )}
        </div>
        <LightboxInspector
          key={`${item.kind}:${item.url}`}
          item={item}
          onSeek={(seconds) => {
            const player = preview.current?.querySelector<HTMLMediaElement>('video, audio');
            if (!player) return;
            player.pause();
            player.currentTime = seconds;
          }}
        />
      </div>
    </div>
  );
}
