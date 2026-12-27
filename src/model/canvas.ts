import type { ObjectId } from "mongodb";
import { z } from "zod";
import type { CanvasModelProvider } from "@/model/canvas-model";
import { objectIdSchema } from "@/model/primitives";
import type { CanvasAgentOp, CanvasAgentQuestion } from "@/model/canvas-agent";
import { type CanvasSettingsData, canvasSettingsDataSchema } from "@/model/canvas-settings";

// "settings" holds a tool's settings (Explainer, Swap, Teleport); it never runs.
export type CanvasNodeType = "media" | "prompt" | "model" | "character" | "settings";
export type CanvasMediaKind = "image" | "video" | "audio";
// Generated scene and auxiliary assets belong to a specific rendered output.
export type MotionArtwork = {
  scene: unknown;
  firstUrl?: string;
  lastUrl?: string;
  svgUrl?: string;
  underlayUrl?: string;
};

const motionArtworkSchema: z.ZodType<MotionArtwork> = z.object({
  scene: z.unknown(),
  firstUrl: z.string().optional(),
  lastUrl: z.string().optional(),
  svgUrl: z.string().optional(),
  underlayUrl: z.string().optional(),
});

export type CanvasAspectRatio = "4:5" | "16:9" | "9:16" | "1:1" | "4:3" | "3:4" | "3:2" | "2:3" | "21:9" | "2:1" | "1:2" | "9:21";
export type CanvasResolution = "1k" | "2k" | "4k" | "480p" | "720p" | "1080p";
export type CanvasNodeStatus =
  | "idle"
  | "queued"
  | "running"
  | "completed"
  | "failed";

// Local image/video drop. Kept off the saved graph until the upload settles.
export type CanvasMediaUploadState = {
  phase: "uploading" | "failed";
  // 0–100 when the upload reports a percentage. Absent means an indeterminate upload.
  progress?: number;
  error?: string;
};
export type CanvasOutputKind = "image" | "video" | "audio" | "text";
export type CanvasJobStatus = "queued" | "running" | "completed" | "failed";
export type CanvasJobDomainKind = "video" | "jutsu" | "teleport" | "worker_ffmpeg" | "explainer_frame";

// Word offsets index the displayed cue after language conversion.
const captionCueSchema = z.object({
  start: z.number().nonnegative(), end: z.number().nonnegative(), text: z.string(),
  words: z.array(z.object({
    start: z.number().nonnegative(), end: z.number().nonnegative(),
    from: z.number().int().nonnegative(), to: z.number().int().nonnegative(),
  })).optional(),
});
export const captionTimingsSchema = z.array(captionCueSchema);
export type CanvasCaptionCue = z.infer<typeof captionCueSchema>;

// Probe of one output or uploaded file. `url` says which file; a new file needs a new probe.
export type CanvasMediaMeta = {
  url: string;
  captionTimings?: CanvasCaptionCue[];
  // Content version of the original used to estimate this depth map.
  derivedFrom?: string;
  durationSec?: number;
  hasAudio?: boolean;
  width?: number;
  height?: number;
  // 540p preview copy of a long or very large video (previews only; renders use `url`).
  proxyUrl?: string;
};

// Keep the saved values and the public type in sync.
export const videoPromptModeSchema = z.enum(['raw', 'enhance', 'cinematic', 'director']);
export type VideoPromptMode = z.infer<typeof videoPromptModeSchema>;

// Serializable payload stored on each node in the Interactive Node Canvas Editor.
export type CanvasNodeData = {
  label?: string;
  // Media node fields. A character node reuses the preview URL and adds characterId.
  mediaKind?: CanvasMediaKind;
  mediaUrl?: string;
  fileName?: string;
  // Present only while a dropped image or video is uploading or showing a failure.
  mediaUpload?: CanvasMediaUploadState;
  characterId?: string;
  // Prompt node fields
  text?: string;
  // Model node fields
  modelId?: string;
  presetId?: string;
  prompt?: string;
  negativePrompt?: string;
  aspectRatio?: CanvasAspectRatio;
  resolution?: CanvasResolution;
  durationSeconds?: number;
  videoPromptMode?: VideoPromptMode;
  seed?: number;
  toolParams?: Record<string, unknown>;
  // Execution state cached on node for instant reload
  status?: CanvasNodeStatus;
  lastJobId?: string;
  outputUrl?: string;
  outputKind?: CanvasOutputKind;
  motionArtwork?: MotionArtwork;
  lastError?: string;
  lastCostUsd?: number;
  // Read-only display receipt, hydrated from the matching authorized job (not saveable).
  lastRefundJobId?: string;
  lastRefundedUsd?: number;
  // Display hint only. Finalization always looks up the original paid job.
  klingDraft?: { jobId: string; seconds: number };
  // ISO time an input change cleared this preview; older outputs must not come back.
  outputClearedAt?: string;
  // outputUrl that was made before an input changed; equal to outputUrl means "old version".
  staleOutputUrl?: string;
  // Length, sound, and size of outputUrl (model) or mediaUrl (media node).
  outputMeta?: CanvasMediaMeta;
  // Settings node fields (`type: "settings"`); `kind` says which tool the settings are for.
  settings?: CanvasSettingsData;
};

export type CanvasNode = {
  id: string;
  type: CanvasNodeType;
  position: { x: number; y: number };
  data: CanvasNodeData;
};

export type CanvasEdge = {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
};

export type CanvasViewport = {
  x: number;
  y: number;
  zoom: number;
};

export type CanvasFlowRunStatus = "running" | "completed" | "failed" | "stopped";

export type CanvasFlowRunState = {
  flowRunId: string;
  // Trusted initiating identity; observers must never replace the payer.
  runnerUserId?: string;
  spendingCaps?: {nodeId:string;usd:number;metered?:boolean}[];
  assistantApproval?: { settings: string; costs: Record<string, number | null>; tokenRates?: Record<string, CanvasTextTokenRates> };
  status: CanvasFlowRunStatus;
  currentWave: number;
  totalWaves: number;
  waveIndex: number;
  waves: string[][];
  activeWaveJobIds: string[];
  failedNodeIds: string[];
  // Skipped descendants are not failed submissions and may retain prior outputs.
  blockedNodeIds?: string[];
  creditBlocked?: boolean;
  // Finished branches can be ahead of the earliest unfinished wave.
  settledNodeIds?: string[];
  // Completed previews this run must regenerate, including nodes downstream of one.
  rerunNodeIds?: string[];
  // Run Flow regenerates every node, including ones that already have a preview.
  rerunAll?: boolean;
  // Explicit single-node requests appended while the scheduler is already running.
  requestedNodeIds?: string[];
  waitForNodeIds?: string[];
  // Server-only consent for one consumer and its exact outdated previews.
  outdatedApprovals?: { nodeId: string; inputs: { id: string; outputUrl: string }[] }[];
  requestRevision?: number;
  aborted?: boolean;
  error?: string;
  startedAt: Date;
  updatedAt: Date;
  // Short lease so a poll and the local runner cannot start the same wave twice.
  stepLockUntil?: Date;
};

export type CanvasGroupKind =
  | "explainer"
  | "talking-head"
  | "life"
  | "poster"
  | "swap"
  | "teleport"
  | "custom";
export type CanvasGroupColor = "lime" | "sky" | "violet" | "amber" | "rose" | "slate";

// Settings a director group was planned with, so a replacement keeps them.
export type CanvasGroupParams = {
  characterId?: string;
  language?: string;
  skillSlug?: string;
  durationPreset?: string;
  aspectRatio?: CanvasAspectRatio;
  framing?: string;
};

// A titled frame around related nodes. A node belongs to at most one group; groups do not nest.
export type CanvasGroup = {
  id: string;
  title: string;
  color: CanvasGroupColor;
  kind: CanvasGroupKind;
  memberIds: string[];
  collapsed?: boolean;
  params?: CanvasGroupParams;
};

// One library folder that holds canvases. Canvases without folderId stay unfiled.
export type CanvasFolder = {
  _id: ObjectId;
  clerkUserId: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
};

// Lightweight projection for the dashboard and editor switcher.
export type CanvasProjectListItem = Pick<CanvasProject,
  '_id' | 'clerkUserId' | 'title' | 'thumbnailUrl' | 'folderId' | 'createdAt' | 'updatedAt'
> & { nodeCount: number };

export type CanvasProject = {
  // Server-managed approval locks are independent of editable graph history.
  outputLocks?: import('./canvas-review').OutputLock[];
  _id: ObjectId;
  clerkUserId: string;
  // Revocable read-only link, never part of editor or library DTOs.
  publicLinkKey?: string;
  // Accepted collaborators only; pending invitations never grant access.
  editorUserIds?: string[];
  // Server-only grants, issued when an authorized member selects a private resource.
  resourceGrants?: import('@/service/canvas/sharing/resources').CanvasResourceGrant[];
  title: string;
  thumbnailUrl?: string;
  // Missing on canvases that have not been filed into a folder.
  folderId?: ObjectId;
  viewport: CanvasViewport;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  // Missing on canvases saved before groups existed; those get groups inferred once on load.
  groups?: CanvasGroup[];
  agentUndo?: import('./canvas-agent').CanvasAgentUndo;
  activeFlowRun?: CanvasFlowRunState;
  parallelFlowRuns?: Record<string, CanvasFlowRunState>;
  createdAt: Date;
  updatedAt: Date;
};

// Keep both tiers in the approved quote until measured usage is available.
const tokenRateSchema = z.object({
  inputUsdPerMillion: z.number().finite().nonnegative(),
  outputUsdPerMillion: z.number().finite().nonnegative(),
});
const canvasTextTokenRatesSchema = tokenRateSchema.extend({
  longContext: tokenRateSchema.extend({ aboveInputTokens: z.number().int().positive() }).optional(),
});
export type CanvasTextTokenRates = z.infer<typeof canvasTextTokenRatesSchema>;

// Execution audit trail & billing record in the `canvas_jobs` collection.
export type CanvasJob = {
  _id: ObjectId;
  clerkUserId: string;
  canvasId: ObjectId;
  nodeId: string;
  flowRunId?: string;
  provider: CanvasModelProvider;
  modelId: string;
  providerModelId: string;
  presetId?: string;
  status: CanvasJobStatus;
  dispatchPhase?: 'dispatching' | 'accepted' | 'uncertain';
  refundedUsd?: number;
  domainKind?: CanvasJobDomainKind;
  externalJobId?: string;
  statusUrl?: string;
  inputSnapshot: Record<string, unknown>;
  // Trusted completion provenance and approved metered price, never taken from graph edits.
  outputNodePatch?: Partial<CanvasNodeData>;
  approvedTokenRates?: CanvasTextTokenRates;
  tokenCapUsd?: number;
  chargedUsd: number;
  spendEventKey?: string;
  refundedAt?: Date;
  outputUrl?: string;
  outputKind?: CanvasOutputKind;
  motionArtwork?: MotionArtwork;
  error?: string;
  // Fused FFmpeg chain: the head job lists the follower jobs it renders in the same worker run.
  fusedJobIds?: string[];
  // Follower job: settled by this head job, never dispatched on its own.
  fusedIntoJobId?: string;
  createdAt: Date;
  updatedAt: Date;
};

// Metadata is private to a member, even when the canvas is shared.
export type CanvasAgentThread = {
  _id: ObjectId;
  canvasId: ObjectId;
  clerkUserId: string;
  threadId: string;
  title?: string;
  pinned: boolean;
  createdAt: Date;
};

// The default conversation keeps the original missing threadId on disk.
export type CanvasAgentMessage = {
  activity?: { labels: string[]; startedAt: number; finishedAt: number };
  pinnedAt?: Date;
  threadId?: string;
  // Server-only checkpoints, scoped to the personal conversation.
  memory?: import('./canvas-creative-plan').ProjectMemory;
  plan?: import('./canvas-creative-plan').CreativePlan | null;
  _id: ObjectId;
  canvasId: ObjectId;
  clerkUserId: string;
  role: "user" | "assistant";
  text: string;
  language: string;
  // Graph edits made during this assistant turn (shown as chips with Undo).
  ops?: CanvasAgentOp[];
  conflicts?: number;
  undone?: boolean;
  executionQuote?: import('@/model/canvas-agent').CanvasAgentExecutionQuote;
  executionConfirmedAt?: Date;
  // Multiple-choice question the assistant is waiting on (answered by the next user message).
  question?: CanvasAgentQuestion;
  // Public image URLs the user attached on this turn.
  imageUrls?: string[];
  // PDF attachments uploaded to the user's dedicated Blob folder.
  documents?: { url: string; name: string }[];
  createdAt: Date;
};

export const canvasNodeTypeSchema = z.enum(["media", "prompt", "model", "character", "settings"]);
export const canvasMediaKindSchema = z.enum(["image", "video", "audio"]);
export const canvasAspectRatioSchema = z.enum([
  "16:9",
  "9:16",
  "1:1",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "21:9",
  "2:1",
  "1:2",
  "9:21",
  "4:5",
]);
export const canvasResolutionSchema = z.enum(["1k", "2k", "4k", "480p", "720p", "1080p"]);
export const canvasNodeStatusSchema = z.enum([
  "idle",
  "queued",
  "running",
  "completed",
  "failed",
]);
export const canvasOutputKindSchema = z.enum(["image", "video", "audio", "text"]);
export const canvasJobStatusSchema = z.enum([
  "queued",
  "running",
  "completed",
  "failed",
]);
export const canvasJobDomainKindSchema = z.enum([
  "video",
  "jutsu",
  "teleport",
  "worker_ffmpeg",
  "explainer_frame",
]);
export const canvasModelProviderSchema = z.enum([
  "mentalok",
  "openrouter",
  "google",
  "minimax",
  "argolink",
  "higgsfield",
  "scro",
  "ffmpeg",
]);

export const canvasMediaMetaSchema: z.ZodType<CanvasMediaMeta> = z.object({
  url: z.string().min(1),
  durationSec: z.number().finite().nonnegative().optional(),
  hasAudio: z.boolean().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  proxyUrl: z.string().url().optional(),
  captionTimings: captionTimingsSchema.optional(),
  derivedFrom: z.string().min(1).optional(),
});

export const canvasMediaUploadSchema = z.object({
  phase: z.enum(["uploading", "failed"]),
  progress: z.number().min(0).max(100).optional(),
  error: z.string().optional(),
});

// True while a dropped image or video is still a placeholder.
export function isUnsettledMediaUpload(
  data: { mediaUpload?: { phase?: string } } | undefined,
): boolean {
  const phase = data?.mediaUpload?.phase;
  return phase === "uploading" || phase === "failed";
}

export const canvasNodeDataSchema: z.ZodType<CanvasNodeData> = z.preprocess((value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const data = { ...value } as Record<string, unknown>;
  // Every top-level node-data field is optional. BSON serializes explicit
  // undefined values as null; normalize those unset fields on read/save.
  // Do not recurse into toolParams: nested null values may be meaningful.
  for (const key of Object.keys(data)) {
    if (data[key] === null) delete data[key];
  }
  return data;
}, z.object({
  label: z.string().optional(),
  mediaKind: canvasMediaKindSchema.optional(),
  mediaUrl: z.string().optional(),
  fileName: z.string().optional(),
  mediaUpload: canvasMediaUploadSchema.optional(),
  characterId: z.string().optional(),
  text: z.string().optional(),
  modelId: z.string().optional(),
  presetId: z.string().optional(),
  prompt: z.string().optional(),
  negativePrompt: z.string().optional(),
  aspectRatio: canvasAspectRatioSchema.optional(),
  resolution: canvasResolutionSchema.optional(),
  durationSeconds: z.number().finite().positive().optional(),
  videoPromptMode: videoPromptModeSchema.optional(),
  seed: z.number().int().optional(),
  toolParams: z.record(z.string(), z.unknown()).optional(),
  status: canvasNodeStatusSchema.optional(),
  lastJobId: z.string().optional(),
  outputUrl: z.string().optional(),
  outputKind: canvasOutputKindSchema.optional(),
  motionArtwork: motionArtworkSchema.optional(),
  lastError: z.string().optional(),
  lastCostUsd: z.number().finite().nonnegative().optional(),
  klingDraft: z.object({ jobId: z.string().regex(/^[a-f0-9]{24}$/), seconds: z.number().int().min(3).max(45) }).optional(),
  outputClearedAt: z.string().optional(),
  staleOutputUrl: z.string().optional(),
  outputMeta: canvasMediaMetaSchema.optional(),
  settings: canvasSettingsDataSchema.optional(),
}));

export const canvasNodeSchema: z.ZodType<CanvasNode> = z.object({
  id: z.string().min(1),
  type: canvasNodeTypeSchema,
  position: z.object({
    x: z.number().finite(),
    y: z.number().finite(),
  }),
  data: canvasNodeDataSchema,
});

export const canvasEdgeSchema: z.ZodType<CanvasEdge> = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  sourceHandle: z.string().min(1),
  target: z.string().min(1),
  targetHandle: z.string().min(1),
});

export const canvasViewportSchema: z.ZodType<CanvasViewport> = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  zoom: z.number().finite().positive(),
});

export const canvasFlowRunStateSchema: z.ZodType<CanvasFlowRunState> = z.object({
  flowRunId: z.string().min(1),
  runnerUserId: z.string().min(1).optional(),
  spendingCaps: z.array(z.object({nodeId:z.string(),usd:z.number().finite().nonnegative(),metered:z.boolean().optional()})).optional(),
  assistantApproval: z.object({settings:z.string(),costs:z.record(z.string(),z.number().nullable()),tokenRates:z.record(z.string(),canvasTextTokenRatesSchema).optional()}).optional(),
  status: z.enum(["running", "completed", "failed", "stopped"]),
  currentWave: z.number().int().min(0),
  totalWaves: z.number().int().min(0),
  waveIndex: z.number().int().min(0),
  waves: z.array(z.array(z.string())),
  activeWaveJobIds: z.array(z.string()),
  failedNodeIds: z.array(z.string()),
  blockedNodeIds: z.array(z.string()).optional(),
  creditBlocked: z.boolean().optional(),
  settledNodeIds: z.array(z.string()).optional(),
  rerunNodeIds: z.array(z.string()).optional(),
  rerunAll: z.boolean().optional(),
  requestedNodeIds: z.array(z.string()).optional(),
  waitForNodeIds: z.array(z.string()).optional(),
  outdatedApprovals: z.array(z.object({ nodeId: z.string(), inputs: z.array(z.object({ id: z.string(), outputUrl: z.string() })) })).optional(),
  requestRevision: z.number().int().min(0).optional(),
  aborted: z.boolean().optional(),
  error: z.string().optional(),
  startedAt: z.date(),
  updatedAt: z.date(),
  stepLockUntil: z.date().optional(),
});

export const canvasGroupKindSchema = z.enum([
  "explainer",
  "talking-head",
  "life",
  "poster",
  "swap",
  "teleport",
  "custom",
]);
export const canvasGroupColorSchema = z.enum(["lime", "sky", "violet", "amber", "rose", "slate"]);

export const canvasGroupSchema: z.ZodType<CanvasGroup> = z.object({
  id: z.string().min(1).max(80),
  title: z.string().max(120),
  color: canvasGroupColorSchema,
  kind: canvasGroupKindSchema,
  memberIds: z.array(z.string().min(1)).max(400),
  collapsed: z.boolean().optional(),
  params: z
    .object({
      characterId: z.string().optional(),
      language: z.string().optional(),
      skillSlug: z.string().optional(),
      durationPreset: z.string().optional(),
      aspectRatio: canvasAspectRatioSchema.optional(),
      framing: z.string().optional(),
    })
    .optional(),
});

export const canvasProjectSchema: z.ZodType<CanvasProject> = z.object({
  _id: objectIdSchema,
  clerkUserId: z.string().min(1),
  editorUserIds: z.array(z.string().min(1)).optional(),
  title: z.string().min(1),
  thumbnailUrl: z.string().optional(),
  folderId: objectIdSchema.optional(),
  viewport: canvasViewportSchema,
  nodes: z.array(canvasNodeSchema),
  edges: z.array(canvasEdgeSchema),
  groups: z.array(canvasGroupSchema).optional(),
  activeFlowRun: canvasFlowRunStateSchema.optional(),
  parallelFlowRuns: z.record(z.string(), canvasFlowRunStateSchema).optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export const canvasJobSchema: z.ZodType<CanvasJob> = z.object({
  _id: objectIdSchema,
  clerkUserId: z.string().min(1),
  canvasId: objectIdSchema,
  nodeId: z.string().min(1),
  flowRunId: z.string().optional(),
  provider: canvasModelProviderSchema,
  modelId: z.string().min(1),
  providerModelId: z.string().min(1),
  presetId: z.string().optional(),
  status: canvasJobStatusSchema,
  domainKind: canvasJobDomainKindSchema.optional(),
  externalJobId: z.string().optional(),
  statusUrl: z.string().optional(),
  inputSnapshot: z.record(z.string(), z.unknown()),
  tokenCapUsd: z.number().finite().nonnegative().optional(),
  chargedUsd: z.number().finite().nonnegative(),
  spendEventKey: z.string().optional(),
  refundedAt: z.date().optional(),
  outputUrl: z.string().optional(),
  outputKind: canvasOutputKindSchema.optional(),
  motionArtwork: motionArtworkSchema.optional(),
  error: z.string().optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
