"use client";

import { useEffect, useRef } from "react";
import type { CanvasNode } from "@/model/canvas";
import { showBrowserGenerationNotice } from "@/presentation/components/app/tasks/browser-generation-notice";
import { useI18n } from "@/presentation/components/i18n-provider";
import { findCanvasModel, type CanvasModelSpec } from "@/service/canvas/catalog/model-catalog";
import { canvasModelDisplayName } from "@/service/canvas/catalog/model-names";
import { currentMediaMeta } from "@/service/canvas/core/media-meta";
import { displayModelText } from "@/service/canvas/core/model-display";
import { isOutputStale } from "@/service/canvas/core/stale-outputs";
import { canvasPageHref } from "../canvas-href";
import { CATEGORY_LABELS } from "../nodes/port-colors";
import { canvasNotificationsEnabled } from "./canvas-notification-preference";

export function useCanvasGenerationNotices(
  canvasId: string,
  canvasTitle: string,
  nodes: readonly CanvasNode[],
  models: readonly CanvasModelSpec[],
) {
  const { locale, t } = useI18n();
  const completed = useRef(new Map<string, string | undefined>());

  useEffect(() => {
    const lang = locale.startsWith("zh") ? "zh-Hant" : "en";
    for (const node of nodes) {
      const { id, type, data } = node;
      if (type !== "model" && type !== "character") continue;
      const receipt = type === "character" ? data.toolParams?.versionId : data.lastJobId;
      const jobId = typeof receipt === "string" ? receipt : undefined;

      // A loaded result is history. A job already running at page load can still finish.
      if (!completed.current.has(id)) {
        completed.current.set(id, data.status === "completed" ? jobId : undefined);
        continue;
      }
      // Fast flow jobs can finish between polls without ever appearing as running.
      if (!jobId || data.status !== "completed" || completed.current.get(id) === jobId || isOutputStale(data)) continue;
      completed.current.set(id, jobId);
      // Consume muted completions too, so re-enabling does not replay old results.
      if (!canvasNotificationsEnabled()) continue;

      const spec = data.modelId ? findCanvasModel(data.modelId, models) : undefined;
      const model = type === "character"
        ? (lang === "en" ? "Character outfit" : "角色造型")
        : displayModelText(spec ? canvasModelDisplayName(spec, locale) : data.modelId ?? "");
      const name = displayModelText(data.label?.trim() || data.fileName?.trim() || model || id);
      const kind = data.outputKind ?? spec?.output.type;
      const kindLabel = kind ? CATEGORY_LABELS[kind][lang] : (lang === "en" ? "Node" : "節點");
      const meta = currentMediaMeta(node);
      const visual = kind === "image" || kind === "video";
      const size = meta?.width && meta.height ? `${meta.width}×${meta.height}` : data.resolution?.replace("k", "K");
      const seconds = meta?.durationSec ?? data.durationSeconds;
      const details = [
        model !== name && model,
        spec && spec.category !== kind && CATEGORY_LABELS[spec.category][lang],
        visual && size,
        visual && data.aspectRatio,
        (kind === "audio" || kind === "video") && seconds && `${seconds}s`,
        canvasTitle,
      ];
      void showBrowserGenerationNotice({
        tag: `gen:canvas:${canvasId}:${jobId}`,
        title: t("tasksPage.doneToast", { detail: `${name} · ${kindLabel}` }),
        body: details.filter(Boolean).join(" · "),
        image: kind === "image" ? data.outputUrl?.trim() : undefined,
        href: canvasPageHref(canvasId, window.location.search),
      });
    }
  }, [canvasId, canvasTitle, nodes, models, locale, t]);
}
