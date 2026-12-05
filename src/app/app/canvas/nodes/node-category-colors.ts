import type { CanvasNodeData } from "@/model/canvas";
import type { CanvasModelSpec } from "@/service/canvas/catalog/model-catalog";

export const NODE_CATEGORY_COLORS = {
  image: "#38bdf8", video: "#a78bfa", audio: "#f59e0b",
  text: "#c6f24b", tool: "#2dd4bf", settings: "#fb923c",
} as const;

export function nodeCategoryColor(type: string | undefined, data: CanvasNodeData, catalog: readonly CanvasModelSpec[]): string {
  if (type === "media") return NODE_CATEGORY_COLORS[data.mediaKind ?? "image"];
  if (type === "character") return NODE_CATEGORY_COLORS.image;
  if (type === "prompt") return NODE_CATEGORY_COLORS.text;
  if (type === "settings") return NODE_CATEGORY_COLORS.settings;
  const spec = catalog.find((model) => model.id === data.modelId);
  if (!spec) return NODE_CATEGORY_COLORS.tool;
  if (["scro-tool", "ffmpeg", "editing", "segmentation", "upscale"].includes(spec.category)) return NODE_CATEGORY_COLORS.tool;
  return NODE_CATEGORY_COLORS[spec.output.type];
}
