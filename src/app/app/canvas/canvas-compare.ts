import { isUnsettledMediaUpload, type CanvasEdge, type CanvasMediaKind, type CanvasNode } from "@/model/canvas";
import { findCanvasModel, type CanvasModelSpec } from "@/service/canvas/catalog/model-catalog";
import { estimateCanvasModelCostUsd } from "@/service/canvas/catalog/pricing";
import { CANVAS_TEXT_FLASH_ID } from "@/service/canvas/catalog/text-models";
import { getNodeOutputPortType, validateEdgeConnection } from "@/service/canvas/core/graph/ports";
import { extractMediaUrl } from "@/service/canvas/core/graph/inputs";
import { currentMediaMeta } from "@/service/canvas/core/media-meta";

export type CompareAddition = { nodes: CanvasNode[]; edges: CanvasEdge[] };
export type CompareItem = {
  node: CanvasNode;
  url: string;
  kind: CanvasMediaKind;
  title: string;
  costUsd?: number;
  estimated: boolean;
};

type Catalog = readonly CanvasModelSpec[];

// Preserve the order shown in the dialog when wiring reference images.
export function compareItems(nodes: readonly CanvasNode[], selectedIds: readonly string[], models: Catalog): CompareItem[] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const items: CompareItem[] = [];
  for (const id of new Set(selectedIds)) {
    const node = byId.get(id);
    if (!node || isUnsettledMediaUpload(node.data)) continue;
    const url = extractMediaUrl(node);
    const { data } = node;
    const kind = (node.type === "model" ? data.outputKind : undefined) ?? getNodeOutputPortType(node, models);
    if (!url || (kind !== "image" && kind !== "video" && kind !== "audio")) continue;
    const spec = data.modelId ? findCanvasModel(data.modelId, models) : undefined;
    const estimated = data.lastCostUsd == null && !!spec;
    items.push({ node, url, kind, estimated,
      title: data.label || data.fileName || spec?.name || node.id,
      costUsd: data.lastCostUsd ?? (spec && spec.basePriceUsd !== null ? estimateCanvasModelCostUsd(spec, data) : undefined),
    });
  }
  return items;
}

function beside(items: CompareItem[]) {
  return { x: Math.max(...items.map(i => i.node.position.x)) + 480, y: Math.min(...items.map(i => i.node.position.y)) };
}

// Reuse the original asset, without copying job state or charging for generation.
export function selectOutput(items: CompareItem[], item: CompareItem, isZh: boolean): CompareAddition {
  return { edges: [], nodes: [{
    id: `media-${crypto.randomUUID()}`, type: "media", position: beside(items),
    data: { label: `${isZh ? "已選" : "Selected"} · ${item.title}`.slice(0, 100), mediaKind: item.kind,
      mediaUrl: item.url, fileName: item.node.data.fileName, outputMeta: currentMediaMeta(item.node) },
  }] };
}

function analyzerEdges(inputs: CompareItem[], spec: CanvasModelSpec, models: Catalog, target: CanvasNode) {
  if (!inputs.length || !spec.available || spec.category !== "text") return null;
  const nodes = [...inputs.map(i => i.node), target];
  const edges: CanvasEdge[] = [];
  for (const { node, kind } of inputs) {
    const port = spec.inputs.find(p => p.type === kind);
    if (!port) return null;
    const edge = { id: `e-${target.id}-${edges.length}`, source: node.id, sourceHandle: "output", target: target.id, targetHandle: port.id };
    if (!validateEdgeConnection(nodes, edges, edge, models).valid) return null;
    edges.push(edge);
  }
  return edges;
}

export function analyzerModels(inputs: CompareItem[], models: Catalog) {
  return models.filter(spec => analyzerEdges(inputs, spec, models, {
    id: "compare-preview", type: "model", position: { x: 0, y: 0 }, data: { modelId: spec.id },
  })).sort((a, b) => Number(b.id === CANVAS_TEXT_FLASH_ID) - Number(a.id === CANVAS_TEXT_FLASH_ID));
}

export function createAnalyzer(items: CompareItem[], inputs: CompareItem[], spec: CanvasModelSpec, models: Catalog, isZh: boolean): CompareAddition | null {
  const compare = inputs.length > 1;
  const task = compare
    ? (isZh ? "比較各素材的品質、清晰度及瑕疵，按編號列出優缺點並推薦最佳選擇。" : "Compare quality, clarity and artifacts. Give pros and cons by number and recommend a winner.")
    : (isZh ? "分析素材內容、風格、品質及瑕疵，提出具體改善建議。" : "Analyze content, style, quality and artifacts. Suggest concrete improvements.");
  const target: CanvasNode = {
    id: `model-${crypto.randomUUID()}`, type: "model", position: beside(items),
    data: { modelId: spec.id, presetId: spec.defaultPresetId, label: isZh ? "素材分析" : "Media analysis",
      prompt: [task, ...inputs.map(i => `${items.indexOf(i) + 1}. ${i.kind}`)].join("\n") },
  };
  const edges = analyzerEdges(inputs, spec, models, target);
  return edges ? { nodes: [target], edges } : null;
}
