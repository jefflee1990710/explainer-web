import type { CanvasEdge, CanvasNode } from "@/model/canvas";
import { STATIC_CANVAS_MODELS, type CanvasModelSpec } from "@/service/canvas/catalog/model-catalog";
import { displayModelText } from '@/service/canvas/core/model-display';
import { getNodeOutputPortType } from "@/service/canvas/core/graph";

export type PromptInputReference = { id: string; text: string; name: string };

// Keep incoming wire order so numbered references match the node's inputs.
export function promptInputReferences(nodeId: string, nodes: readonly CanvasNode[], edges: readonly CanvasEdge[], catalog: readonly CanvasModelSpec[] = STATIC_CANVAS_MODELS): PromptInputReference[] {
  const counts = new Map<string, number>();
  const references: PromptInputReference[] = [];
  for (const edge of edges) {
    if (edge.target !== nodeId || edge.targetHandle === "settings" || edge.targetHandle === "prompt") continue;
    const source = nodes.find((node) => node.id === edge.source);
    if (!source) continue;
    const kind = getNodeOutputPortType(source, catalog, edge.sourceHandle);
    if (kind !== "image" && kind !== "video" && kind !== "audio" && kind !== "text") continue;
    const number = (counts.get(kind) ?? 0) + 1;
    counts.set(kind, number);
    const text = edge.targetHandle === "startImage" ? "Start image" : edge.targetHandle === "endImage" ? "End image" : `Input ${kind} ${number}`;
    references.push({ id: edge.id, text, name: displayModelText(source.data.label || source.data.fileName || source.data.modelId || text) });
  }
  return references;
}
