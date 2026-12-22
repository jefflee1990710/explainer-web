import { DEPTH_REFRAME_MODEL_ID } from '@/service/canvas/core/depth-reframe';
import { SKETCH_ID, sketchDefaults } from '../nodes/sketch-options';
import type { CanvasEdge, CanvasNode } from "@/model/canvas";
import type { CanvasModelSpec } from "@/model/canvas-model";
import { canvasModelDisplayName } from "@/service/canvas/catalog/model-names";
import { formatCanvasModelCostUsd } from "@/service/canvas/catalog/pricing";
import { canvasTextUserRates, formatTextTokenRate } from "@/service/canvas/catalog/text-token-price";
import {
  VIDEO_STYLE_TRANSFER_MODEL_ID,
  videoStyleTransferNodeData,
} from "@/service/canvas/catalog/video-style-transfer";
import { emptyCharacterBlueprintData } from "@/service/canvas/core/character-blueprint";
import { validateEdgeConnection } from "@/service/canvas/core/graph";
import { SETTINGS_HANDLE } from "@/service/canvas/core/settings/types";

type Catalog = readonly CanvasModelSpec[];
type Point = CanvasNode["position"];
export type SmartAnchor = { nodeId: string; type: "source" | "target"; id: string };
export type SmartChoice = {
  key: string;
  title: string;
  detail: string;
  price: string;
  recommended: boolean;
  node: CanvasNode;
  edge: CanvasEdge;
};
export type StarterTask = "image" | "video" | "character" | "ad" | "poster" | "edit";

// Multi-card tools require their own setup flows and cannot be placed as a bare model.
const special = new Set([
  "scro:life",
  "scro:poster",
  "scro:explainer",
  "scro:talking-head",
  "scro:swap",
  "scro:teleport",
  "scro:auto-captions",
]);
const available = (m: CanvasModelSpec) =>
  !m.hiddenInSidebar && m.available !== false && m.runtimeStatus !== "unavailable" && !special.has(m.id);
const preferred = ["openrouter:bytedance-seed/seedream-5-5", "openrouter:bytedance/seedance-2.5", "scro:tts"];

function modelNode(spec: CanvasModelSpec, position: Point, catalog: Catalog): CanvasNode {
  const data = spec.id === SKETCH_ID ? sketchDefaults(catalog) :
    spec.id === "scro:character"
      ? emptyCharacterBlueprintData()
      : spec.id === VIDEO_STYLE_TRANSFER_MODEL_ID
        ? videoStyleTransferNodeData(catalog)
        : {
            modelId: spec.id,
            presetId: spec.defaultPresetId,
            durationSeconds: spec.defaultDurationSeconds,
            prompt: "",
            status: "idle" as const,
          };
  return { id: `model-${crypto.randomUUID()}`, type: "model", position, data };
}

// Return one option per actual handle. Never replace an existing input on a blank drop.
export function smartChoices(
  anchor: SmartAnchor,
  position: Point,
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
  catalog: Catalog,
  zh: boolean,
): SmartChoice[] {
  const origin = nodes.find((n) => n.id === anchor.nodeId);
  if (!origin) return [];
  const downstream = anchor.type === "source";
  const locale = zh ? "zh-Hant" : "en";
  const choices: SmartChoice[] = [];
  function offer(node: CanvasNode, handle: string, title: string, detail: string, spec?: CanvasModelSpec) {
    const edge: CanvasEdge = {
      id: `e-${crypto.randomUUID()}`,
      source: downstream ? anchor.nodeId : node.id,
      sourceHandle: downstream ? anchor.id : handle,
      target: downstream ? node.id : anchor.nodeId,
      targetHandle: downstream ? handle : anchor.id,
    };
    if (!validateEdgeConnection([...nodes, node], edges, edge, catalog).valid) return;
    const price =
      !spec || spec.provider === "ffmpeg" || (spec.id === DEPTH_REFRAME_MODEL_ID && !available(spec))
        ? zh
          ? "免費"
          : "Free"
        : spec.category === "text"
          ? formatTextTokenRate(canvasTextUserRates(spec.id), zh)
          : `≈ ${formatCanvasModelCostUsd(spec, { durationSeconds: node.data.durationSeconds, resolution: node.data.resolution, referenceImages: handle === "refImages" ? 1 : 0 })}`;
    const recommended =
      !spec ||
      (preferred.includes(spec.id) &&
        ["prompt", "output", "startImage", "refImages", "video", "refAudio"].includes(handle)) ||
      (downstream && ["ffmpeg:trim-speed", "ffmpeg:audio-trim", "ffmpeg:audio-mux"].includes(spec.id));
    choices.push({
      key: `${spec?.id ?? node.type}:${handle}`,
      node,
      edge,
      title,
      detail,
      price,
      recommended,
    });
  }
  if (!downstream || origin.type === "settings") {
    offer(
      { id: `prompt-${crypto.randomUUID()}`, type: "prompt", position, data: { label: "Prompt", text: "" } },
      downstream ? SETTINGS_HANDLE : "output",
      zh ? "撰寫提示詞" : "Write a prompt",
      zh ? "文字" : "Text",
    );
  }
  if (!downstream && anchor.id === SETTINGS_HANDLE) {
    offer(
      {
        id: `settings-${crypto.randomUUID()}`,
        type: "settings",
        position,
        data: { label: "Setting", settings: { vars: {} } },
      },
      "output",
      zh ? "新增設定" : "Add settings",
      zh ? "變數" : "Variables",
    );
  }
  const actions = zh
    ? { image: "生成圖片", video: "製作影片", text: "撰寫文字", audio: "製作音訊" }
    : { image: "Create image", video: "Create video", text: "Write text", audio: "Create audio" };
  // Offer the local editor only as an image destination, never as an executable source.
  const editor = catalog.find(m => m.id === DEPTH_REFRAME_MODEL_ID && !m.hiddenInSidebar);
  if (downstream && editor && !available(editor)) {
    const node = modelNode(editor, position, catalog);
    for (const port of editor.inputs) {
      if (port.id === 'originalImage' || port.id === 'depthMap') {
        offer(node, port.id, canvasModelDisplayName(editor, locale), port.labels[locale], editor);
      }
    }
  }
  for (const spec of catalog.filter(available)) {
    const node = modelNode(spec, position, catalog);
    const ports = downstream ? spec.inputs : [spec.output, ...(spec.extraOutputs ?? [])];
    const title = canvasModelDisplayName(spec, locale);
    if (downstream && origin.type === "settings") {
      offer(node, SETTINGS_HANDLE, title, zh ? "套用設定" : "Apply settings", spec);
      continue;
    }
    for (const port of ports) {
      offer(node, port.id, title, `${actions[spec.output.type]} · ${port.labels[locale]}`, spec);
    }
  }
  return choices.sort((a, b) => Number(b.recommended) - Number(a.recommended));
}

// Use live catalog defaults. Starter actions only create editable, idle nodes.
export function starterGraph(
  task: Exclude<StarterTask, "poster" | "edit">,
  catalog: Catalog,
  zh: boolean,
): { nodes: CanvasNode[]; edges: CanvasEdge[] } | null {
  const models = catalog.filter(available);
  const nodes: CanvasNode[] = [];
  const edges: CanvasEdge[] = [];
  for (const kind of task === "ad" ? ["image", "video"] : [task]) {
    const matches = models.filter((m) =>
      kind === "character"
        ? m.id === "scro:character"
        : m.category === kind &&
          m.inputs.some((p) => p.id === "prompt") &&
          (task !== "ad" || kind !== "video" || m.inputs.some((p) => p.id === "startImage")),
    );
    const spec = matches.find((m) => preferred.includes(m.id)) ?? matches[0];
    if (!spec) return null;
    const node = modelNode(spec, { x: 80 + nodes.length * 520, y: 80 }, catalog);
    if (task === "ad")
      node.data.prompt =
        kind === "image"
          ? zh
            ? "為氣泡水設計產品主視覺，冰涼罐身、清晨側光、乾淨背景。"
            : "Sparkling water campaign. Chilled can, morning side light, clean backdrop."
          : zh
            ? "鏡頭緩慢推近，水珠沿罐身滑落，最後定格產品特寫。"
            : "Slow push in as droplets roll down the can. Hold on the product close-up.";
    nodes.push(node);
  }
  if (task === "ad") {
    const edge = {
      id: `e-${crypto.randomUUID()}`,
      source: nodes[0].id,
      sourceHandle: "output",
      target: nodes[1].id,
      targetHandle: "startImage",
    };
    if (!validateEdgeConnection(nodes, [], edge, catalog).valid) return null;
    edges.push(edge);
  }
  return { nodes, edges };
}
