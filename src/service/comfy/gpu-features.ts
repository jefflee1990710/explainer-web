// Vast GPU / Comfy features stay closed while no GPU worker is running.
export const GPU_FEATURES_CLOSED = true;
export const GPU_FEATURES_CLOSED_ERROR = "此功能暫時關閉。";

export const GPU_CANVAS_MODEL_IDS = [
  "scro:swap",
  "scro:teleport",
  "scro:swap-render",
  "scro:teleport-render",
] as const;

export function gpuFeaturesClosed(): boolean {
  return GPU_FEATURES_CLOSED;
}

export function gpuFeaturesClosedResult(): { ok: false; error: string } {
  return { ok: false, error: GPU_FEATURES_CLOSED_ERROR };
}

export function isGpuCanvasModelId(id: string | undefined): boolean {
  return Boolean(id && (GPU_CANVAS_MODEL_IDS as readonly string[]).includes(id));
}

export function isGpuCanvasTemplateId(id: string | undefined): boolean {
  return id === "scro-swap" || id === "teleport";
}
