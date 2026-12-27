"use client";

import { usePathname } from "next/navigation";
import { StudioCanvasDashboardSkeleton } from "@/presentation/studio/studio-canvas-dashboard-skeleton";
import { StudioCanvasEditorSkeleton } from "@/presentation/studio/studio-canvas-editor-skeleton";
import { StudioLibrarySkeleton } from "@/presentation/studio/studio-library-skeleton";
import { StudioRoomSkeleton } from "@/presentation/studio/studio-room-skeleton";
import { studioRouteSkeletonKind } from "@/presentation/studio/studio-route-skeleton-kind";
import { useRouteTransition } from "@/presentation/studio/route-transition";

// Shared instant skeleton shown while an /app route streams its server data.
export function StudioRouteSkeleton() {
  const pathname = usePathname() || "";
  const { activePathname } = useRouteTransition();
  const kind = studioRouteSkeletonKind(activePathname || pathname);

  if (kind === "canvas-dashboard") return <StudioCanvasDashboardSkeleton />;
  if (kind === "canvas-editor") return <StudioCanvasEditorSkeleton />;
  if (kind === "room") return <StudioRoomSkeleton />;
  return <StudioLibrarySkeleton />;
}
