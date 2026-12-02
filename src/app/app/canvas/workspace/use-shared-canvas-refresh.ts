"use client";

// Refresh the authenticated server snapshot without replacing the live editor instance.
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { CanvasProjectDto } from "@/model/canvas-dto";

export function useSharedCanvasRefresh(project: CanvasProjectDto, accept: (project: CanvasProjectDto) => void) {
  const router = useRouter();
  useEffect(() => { accept(project); }, [project, accept]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 8_000);
    return () => window.clearInterval(timer);
  }, [router, project.id]);
}
