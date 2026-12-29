"use client";

// Shared port colors, runtime status styles, and React Context for Canvas node cards.

import { createContext, useContext } from "react";
import type { CanvasEdge, CanvasNode, CanvasNodeData } from "@/model/canvas";
import type {
  CanvasModelCategory,
  CanvasModelSpec,
  CanvasPortType,
} from "@/service/canvas/catalog/model-catalog";
import type { CanvasLibraryCharacterOption } from "@/model/canvas-dto";
import type { OutdatedReason } from "@/service/canvas/core/stale-outputs";

export const PORT_COLOR_MAP: Record<CanvasPortType, string> = {
  image: "#38bdf8",
  video: "#a78bfa",
  audio: "#f59e0b",
  text: "#c6f24b",
};

export type SidebarCategory = CanvasModelCategory | 'motion-graphics';
export const CATEGORY_LABELS: Record<
  SidebarCategory,
  { "zh-Hant": string; en: string }
> = {
  image: { "zh-Hant": "生圖", en: "Image" },
  video: { "zh-Hant": "影片", en: "Video" },
  audio: { "zh-Hant": "音訊", en: "Audio" },
  text: { "zh-Hant": "文字", en: "Text" },
  'motion-graphics': { 'zh-Hant': '動態圖像', en: 'Motion Graphics' },
  "scro-tool": { "zh-Hant": "Scro 工具", en: "Scro Tool" },
  ffmpeg: { "zh-Hant": "影音處理", en: "Media processing" },
  editing: { "zh-Hant": "圖片編輯", en: "Image editing" },
  segmentation: { "zh-Hant": "去背/分割", en: "Cutout" },
  upscale: { "zh-Hant": "畫質提升", en: "Upscaling" },
};

export type CanvasLightboxItem = {
  url: string;
  kind: "image" | "video" | "audio";
  title?: string;
};

export type CanvasNodeActionsContextValue = {
  readOnly?: boolean;
  reframe?: { canvasId: string; save: () => Promise<void>; markStale: (ids: readonly string[]) => void; refresh: () => void };
  catalog: readonly CanvasModelSpec[];
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
  characterOptions: readonly CanvasLibraryCharacterOption[];
  locale: string;
  projectTitle: string;
  isFlowRunning: boolean;
  flowNodeIds?: ReadonlySet<string>;
  pendingWriterIds?: ReadonlySet<string>;
  waits?: import('@/service/canvas/core/execution-monitor').WaitMap;
  onResolveWait?: (nodeId: string, runAnyway: boolean) => void;
  onUpdateNodeData: (nodeId: string, patch: Partial<CanvasNodeData>) => void;
  onDeleteNode: (nodeId: string) => void;
  onCopyNode: (nodeId: string) => void;
  onRunUpstream?: (target: string) => void;
  onConnectInputs?: (target: string, suggestions: CanvasEdge[]) => void;
  onRevisePrompt?: (target: string) => void;
  onRunNode: (nodeId: string, outdatedInputs?: import('@/service/canvas/core/upstream').OutdatedInputs) => void;
  onFinalizeDraft?: (nodeId: string, confirmation: {jobId: string; confirmedUsd: number}) => void;
  // Swaps a model node to another model of the same kind, dropping wires the new model cannot take.
  onSwapModel: (nodeId: string, modelId: string) => void;
  // Reorders one incoming edge on a multi-connection handle, such as concat videos.
  onReorderTargetEdges: (
    nodeId: string,
    targetHandle: string,
    fromIndex: number,
    toIndex: number,
  ) => void;
  // Character node: generate a new outfit from the connected wardrobe inputs.
  onGenerateOutfit?: (nodeId: string) => void;
  // Empty character node: save the Seedream blueprint into the character library.
  onSaveCharacterBlueprint?: (nodeId: string) => void | Promise<void>;
  onOpenLightbox: (item: CanvasLightboxItem) => void;
  // Starts or retries free Explainer planning on a planning card.
  onPlanExplainer: (nodeId: string) => void | Promise<void>;
  // Expands a Swap or Teleport director into trim → render → grade.
  onBuildScroDirector: (nodeId: string) => void;
  // Nodes whose preview is an old version and why.
  outdatedNodes: ReadonlyMap<string, OutdatedReason>;
  // Opens the bottom timeline drawer for a Sequence node.
  onOpenTimeline?: (nodeId: string, layout?: boolean) => void;
  // Generates image candidates through the workspace's standard job lifecycle.
  onGenerateBrollCandidates?: (nodeId: string, request: import("../timeline/sequence-broll-model").BrollGenerationRequest) => Promise<string[]>;
  // Replaces a concat chain with one Sequence node.
  onConvertConcat?: (nodeId: string) => void;
  // Explainer / Talking Head Director: join clips with Concat nodes or one Sequence.
  onSetDirectorClipJoin?: (directorId: string, mode: "concat" | "sequence") => void;
};

export const CanvasNodeActionsContext =
  createContext<CanvasNodeActionsContextValue | null>(null);

export function useCanvasNodeActions(): CanvasNodeActionsContextValue {
  const ctx = useContext(CanvasNodeActionsContext);
  if (!ctx) {
    throw new Error("useCanvasNodeActions must be used inside CanvasNodeActionsContext");
  }
  return ctx;
}
