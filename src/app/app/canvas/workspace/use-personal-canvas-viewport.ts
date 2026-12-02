"use client";

// Viewport is tab-local UI state, never restored from a collaborator's graph refresh.
import { useCallback } from "react";
import type { CanvasViewport } from "@/model/canvas";

export function usePersonalCanvasViewport(canvasId: string) {
  const key = `scro:canvas:viewport:${canvasId}`;
  const restore = useCallback((): CanvasViewport | null => {
    try {
      const raw = window.sessionStorage.getItem(key);
      if (!raw) return null;
      const value = JSON.parse(raw) as CanvasViewport;
      if (![value.x, value.y, value.zoom].every(Number.isFinite) || value.zoom <= 0) return null;
      return value;
    } catch { return null; }
  }, [key]);
  const remember = useCallback((viewport: CanvasViewport) => {
    try { window.sessionStorage.setItem(key, JSON.stringify(viewport)); }
    catch { /* Storage restrictions must not prevent editing. */ }
  }, [key]);
  return { restore, remember };
}
