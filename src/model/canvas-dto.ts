// Pure JSON-safe DTO and input types for the Interactive Node Canvas Editor (/app/canvas).
// Zero runtime or database imports so Client Components can safely import these types.

import type {
  CanvasEdge,
  CanvasFlowRunStatus,
  CanvasGroup,
  CanvasJobStatus,
  CanvasNode,
  CanvasOutputKind,
  CanvasViewport,
} from "@/model/canvas";
import type { CanvasModelProvider } from "@/model/canvas-model";

export type CanvasFolderDto = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
};

// "all" keeps every canvas; "unfiled" keeps canvases with no folder; otherwise a folder id.
export type CanvasLibrarySelection = "all" | "unfiled" | string;

export type CanvasProjectSummaryDto = {
  id: string;
  // Viewer capability only; never expose the owner's account identifier.
  role?: "owner" | "editor";
  title: string;
  thumbnailUrl?: string;
  nodeCount: number;
  folderId?: string;
  createdAt: string;
  updatedAt: string;
};

export type CanvasFlowRunDto = {
  nodeIds?: string[];
  // Unsettled writers only: watching an upstream does not schedule it.
  pendingNodeIds?: string[];
  canResolveWait?: boolean;
  outdatedApprovals?: { nodeId: string; inputs: { id: string; outputUrl: string }[] }[];
  flowRunId: string;
  status: CanvasFlowRunStatus;
  currentWave: number;
  totalWaves: number;
  failedNodeIds: string[];
  blockedNodeIds?: string[];
  creditBlocked?: boolean;
  error?: string;
};

export type CanvasProjectDto = {
  id: string;
  role?: "owner" | "editor";
  title: string;
  thumbnailUrl?: string;
  viewport: CanvasViewport;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  groups: CanvasGroup[];
  agentUndoId?: string;
  activeFlowRun?: CanvasFlowRunDto;
  activeFlowRuns?: CanvasFlowRunDto[];
  createdAt: string;
  updatedAt: string;
};

export type CanvasJobDto = {
  klingDraft?: import('./canvas').CanvasNodeData['klingDraft'];
  motionArtwork?: import('./canvas').MotionArtwork;
  id: string;
  canvasId: string;
  nodeId: string;
  flowRunId?: string;
  provider: CanvasModelProvider;
  modelId: string;
  providerModelId: string;
  presetId?: string;
  status: CanvasJobStatus;
  externalJobId?: string;
  chargedUsd: number;
  refundedAt?: string;
  // Actual settlement receipt; refundedAt alone is not payment evidence.
  refundedUsd?: number;
  outputUrl?: string;
  outputKind?: CanvasOutputKind;
  error?: string;
  createdAt: string;
  updatedAt: string;
};

export type CanvasLibraryAsset = {
  id: string;
  source: "character" | "product" | "canvas_output" | "outfit";
  name: string;
  mediaKind: "image" | "video" | "audio";
  url: string;
  thumbnailUrl?: string;
  // Face and standing figure, shown together when this asset is a character choice.
  portraitUrl?: string;
  fullBodyUrl?: string;
  createdAt: string;
  // Set on outfit tiles so a drop lands on the matching character input.
  outfitPart?: "hair" | "top" | "pants" | "shoes" | "accessory" | "look";
  outfitPrompt?: string;
  characterId?: string;
};

export type CanvasLibraryCharacterOption = {
  id: string;
  name: string;
  previewUrl?: string;
  // Identity close-up and standing figure, shown together in the character menu.
  portraitUrl?: string;
  fullBodyUrl?: string;
};

export type CanvasLibraryAssetsResult = {
  characters: CanvasLibraryAsset[];
  outfits: CanvasLibraryAsset[];
  products: CanvasLibraryAsset[];
  recentOutputs: CanvasLibraryAsset[];
  characterOptions: CanvasLibraryCharacterOption[];
};

export type CreateCanvasProjectInput = {
  title?: string;
  groups?: CanvasGroup[];
  nodes?: CanvasNode[];
  edges?: CanvasEdge[];
  viewport?: CanvasViewport;
  thumbnailUrl?: string;
  folderId?: string;
};

export type SaveCanvasProjectPatch = {
  title?: string;
  nodes?: CanvasNode[];
  edges?: CanvasEdge[];
  groups?: CanvasGroup[];
  viewport?: CanvasViewport;
  thumbnailUrl?: string;
};
