'use client';

import { useContext } from 'react';
import { ChallengeOpen } from '../challenge-context';
import { NodeImagePreview } from './node-image-preview';
import { NodeVideoPreview } from './node-video-preview';
import { Download, Film, ImageIcon, Maximize2, Music } from "lucide-react";
import { previewMediaUrl } from "@/service/canvas/core/media-proxy";
import { CanvasDownloadButton } from "@/app/app/canvas/canvas-download-button";
import {
  OutdatedPreviewTag,
  PreviousResultTag,
} from "@/app/app/canvas/nodes/outdated-notice";
import type { ModelNodeCardView } from "@/app/app/canvas/nodes/model-node-card-view";

type PreviewProps = Pick<ModelNodeCardView,
  "data" | "projectTitle" | "onOpenLightbox" | "isZh" | "spec" | "displayName" | "isBusy" | "outdated"
>;

export function ModelNodeCardPreview(view: PreviewProps) {
  const { data, projectTitle, onOpenLightbox, isZh, spec, displayName, isBusy, outdated } = view;
  const challengeOpen = useContext(ChallengeOpen);
  const url = data.outputUrl?.trim();
  const kind = data.outputKind ?? spec.output.type;
  if (kind === "text") return null;

  // Auto-layout measures this slot before the first result or media metadata arrives.
  const height = kind === "audio" ? "h-[54px]" : "h-[200px]";
  if (!url) {
    const Icon = kind === "video" ? Film : kind === "audio" ? Music : ImageIcon;
    return (
      <div className={`${height} flex items-center justify-center gap-2 rounded-[10px] border border-dashed border-white/15 bg-black/20 text-xs text-white/45 ${kind === "audio" ? "" : "flex-col"}`}>
        <Icon aria-hidden="true" className="size-5" />
        {isZh ? "尚無預覽" : "No preview yet"}
      </div>
    );
  }

  return (
    <div
      className={`${height} relative overflow-hidden rounded-[10px] border bg-black/50 ${
        outdated ? "border-amber-400/40 opacity-70" : "border-white/10"
      }`}
    >
      {outdated ? <OutdatedPreviewTag isZh={isZh} /> : null}
      {isBusy ? <PreviousResultTag isZh={isZh} /> : null}
      {kind === "video" ? (
        <NodeVideoPreview
          key={url}
          src={previewMediaUrl({ type: "model", data }) ?? url}
          controls
          playsInline
          className="nodrag size-full object-contain"
        />
      ) : kind === "audio" ? (
        <div className="bg-amber-500/8 p-2.5 pr-16">
          <audio preload="none" key={url} src={url} controls className="nodrag h-8 w-full" />
        </div>
      ) : (
        <NodeImagePreview src={url} alt={displayName} className="size-full object-contain" />
      )}
      <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
        <button
          type="button"
          onClick={() => onOpenLightbox({ url, kind, title: displayName })}
          className="nodrag cursor-pointer rounded-md bg-black/70 p-1.5 text-white/90 transition hover:bg-black"
          title={isZh ? "放大預覽" : "Expand"}
        >
          <Maximize2 className="h-3 w-3" />
        </button>
        {challengeOpen && kind === 'video' && !isBusy && !outdated && data.status === 'completed' && data.lastJobId && (
          <a className="nodrag rounded-md bg-[#c6f24b] px-2 py-1 text-xs font-semibold text-black"
            href={`/challenge?job=${encodeURIComponent(data.lastJobId)}#entry`} target="_blank" rel="noopener noreferrer"
            onClick={event => event.stopPropagation()}>
            {isZh ? '參加 $100 挑戰' : 'Enter $100 Challenge'}
          </a>
        )}
        <CanvasDownloadButton
          url={url}
          project={projectTitle}
          title={displayName}
          kind={kind}
          className="rounded-md bg-black/70 p-1.5 text-white/90 transition hover:bg-black"
        >
          <Download className="h-3 w-3" />
        </CanvasDownloadButton>
      </div>
    </div>
  );
}
