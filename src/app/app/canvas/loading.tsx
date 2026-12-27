import { StudioCanvasDashboardSkeleton } from "@/presentation/studio/studio-canvas-dashboard-skeleton";

// Instant feedback while the canvas library streams its server data.
export default function CanvasLoading() {
  return <StudioCanvasDashboardSkeleton />;
}
