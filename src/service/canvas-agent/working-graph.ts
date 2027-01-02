import { avatarLevel } from '@/service/canvas/core/avatar-motion';
import { templateKind, templates } from '@/service/canvas/core/prompt-templates';
// The agent's in-memory working graph and the helpers its tools share:
// node placement, tool-param checks, model listing, and the node summaries get_canvas returns.

import { supportsImageRoles, validImageRoles } from '@/service/canvas/core/image-reference-roles';
import { nodeLabel } from './node-label';
import { motionOutputType } from '@/service/canvas/catalog/motion-models';
import { motionParamPreview, motionSummary } from './motion';
import { ttsParameterIssues } from '@/service/canvas/core/tool-constraints';
import { modelRestrictions } from '@/service/canvas/core/model-restrictions';
import type {
  CanvasEdge,
  CanvasGroup,
  CanvasNode,
  CanvasNodeData,
  CanvasResolution,
} from "@/model/canvas";
import type { CanvasAgentOp, CanvasAgentQuestion } from "@/model/canvas-agent";
import type {
  CanvasLibraryAsset,
  CanvasLibraryCharacterOption,
} from "@/model/canvas-dto";
import type { CanvasToolParamSpec } from "@/model/canvas-model";
import { type CanvasModelSpec, findCanvasModel } from "@/service/canvas/catalog/model-catalog";
import { estimateCanvasModelCostUsd } from "@/service/canvas/catalog/pricing";
import { canvasTextUserRates, formatTextTokenRate } from "@/service/canvas/catalog/text-token-price";
import { canvasGroupsForProject } from "@/service/canvas/core/groups";
import { settingsVars } from "@/service/canvas/core/settings/registry";
import { isOutputStale, markStaleOutputs } from "@/service/canvas/core/stale-outputs";
import { currentMediaMeta } from "@/service/canvas/core/media-meta";
import {
  directorNeedsReplan,
  directorParams,
  directorTextStyle,
  isExplainerDirectorNode,
  readDirectorPlan,
} from "@/service/canvas/directors/explainer-director";
import { EXPLAINER_CARD_LENGTHS } from "@/service/canvas/directors/explainer-length";
import { isTalkingHeadDirectorNode, talkingHeadDirectorParams } from "@/service/canvas/directors/talking-head-director";
import { SCRO_GROUP_MODEL_IDS } from "@/service/canvas-agent/scro-group-tool";
import { runtimeDiagnosis } from './runtime-diagnosis';
import { isPlannerCard, PIXEL_EXPLAINER_ID, readPlannerParams } from '@/service/canvas/directors/explainer-planner';
import { SEQUENCE_MODEL_ID } from "@/model/canvas-sequence";
import { describeSequence } from "@/service/canvas-agent/sequence-describe";
import {
  STYLE_TRANSFER_IMAGE_MODEL_KEY,
  STYLE_TRANSFER_MODEL_ID,
  styleTransferImageModels,
} from "@/service/canvas/core/style-transfer";

import { DIRECTOR_ERROR, hasDirectorIntent, isDirectorModel } from './director-policy';

export const CANVAS_AGENT_MAX_ADDED_NODES = 20;
export const CANVAS_AGENT_MAX_QUESTION_OPTIONS = 6;

export const COLUMN_GAP = 400;
export const ROW_GAP = 40;
// Rough card heights so arranged columns do not overlap.
export const NODE_HEIGHT: Record<CanvasNode["type"], number> = {
  prompt: 190,
  media: 230,
  model: 430,
  character: 520,
  settings: 460,
};
const TEXT_PREVIEW = 240;

export type CanvasAgentWorkingGraph = {
  initialEdges: readonly CanvasEdge[];
  remainingWork?: string[];
  memory?: import('@/model/canvas-creative-plan').ProjectMemory;
  plan?: import('@/model/canvas-creative-plan').CreativePlan | null;
  memoryChanged?: boolean;
  planChanged?: boolean;
  executionRequest?: import('@/model/canvas-agent').CanvasAgentExecutionRequest;
  fitViewNodeIds?: string[];
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  groups: CanvasGroup[];
  catalog: readonly CanvasModelSpec[];
  assets: readonly CanvasLibraryAsset[];
  characters: readonly CanvasLibraryCharacterOption[];
  userMessage: string;
  ops: CanvasAgentOp[];
  addedNodes: number;
  // Set by ask_user; the turn stops and the dock shows it as clickable options.
  question?: CanvasAgentQuestion;
  nextId: () => string;
};

export type CanvasAgentToolResult = Record<string, unknown>;

export function createWorkingGraph(input: {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  // Missing on older canvases; groups are then inferred from node id prefixes.
  groups?: CanvasGroup[];
  catalog: readonly CanvasModelSpec[];
  assets: readonly CanvasLibraryAsset[];
  characters?: readonly CanvasLibraryCharacterOption[];
  // This turn's user message; ask_user uses it to block questions the request already answers.
  message?: string;
  nextId?: () => string;
}): CanvasAgentWorkingGraph {
  const characters =
    input.characters ??
    input.assets
      .filter((a) => a.source === "character")
      .map((a) => ({ id: a.id, name: a.name, previewUrl: a.url }));
  return {
    nodes: input.nodes.map((n) => ({ ...n, data: { ...n.data } })),
    edges: [...input.edges],
    initialEdges: [...input.edges],
    groups: canvasGroupsForProject(input.nodes, input.groups),
    catalog: input.catalog,
    assets: input.assets,
    characters,
    userMessage: input.message ?? "",
    ops: [],
    addedNodes: 0,
    nextId: input.nextId ?? (() => crypto.randomUUID().slice(0, 8)),
  };
}

// Marks the changed nodes' previews and everything downstream as old versions, logged as one op.
export function markStale(g: CanvasAgentWorkingGraph, changedIds: readonly string[]): void {
  const res = markStaleOutputs(g.nodes, g.edges, changedIds);
  if (res.staleIds.length === 0) return;
  g.nodes = res.nodes;
  g.ops.push({ kind: "mark_stale", nodeIds: res.staleIds });
}

export const EXPLAINER_REQUEST = /explainer|解說|講解|解释|讲解/i;
export const TALKING_HEAD_WORDS = /talking[\s-]?head|口播|對鏡頭|对镜头|on[\s-]camera/i;

const TOOL_PARAMS_ALLOWED_KEYS: Record<string, readonly string[]> = {
  "scro:talking-head": ["characterId", "language", "framing", "styleId"],
  "scro:explainer": ["characterId", "language", "skillSlug", "durationPreset", "styleId", "productId"],
  "scro:swap": ["characterId", "swapMode", "lightLookId", "objectTarget", "objectEditMode", "sectionStart", "sectionLength"],
  "scro:teleport": ["sectionStart", "sectionLength", "sceneText"],
  "scro:life": ["characterId", "poseId"],
  "scro:poster": ["characterId", "productId", "styleId"],
  "scro:tts": ["characterId", "language", "voiceSource", "voicePreset", "ttsVoiceId", "ttsSpeed", "ttsConversational", "ttsTimings"],
  "scro:talking-head-clip": ["characterId", "language", "voiceSource", "voicePreset", "ttsVoiceId", "ttsSpeed", "avatarTemplate", "expressiveness"],
  [STYLE_TRANSFER_MODEL_ID]: [STYLE_TRANSFER_IMAGE_MODEL_KEY],
};

const TOOL_PARAM_ENUMS: Record<string, readonly string[]> = {
  language: ["yue", "zh", "en", "ja", "ko"],
  avatarTemplate: ["still", "walk", "turn", "natural", "hands", "pro", "news", "product", "training", "ceo", "hook", "ugc", "podcast", "story", "sales"],
  framing: ["collarbone-close", "waist-up", "handheld-selfie", "full-body"],
  skillSlug: [
    "cartoon-explainer-video-director",
    "paper-cutout-explainer-video-director",
    "papercraft-diorama-director",
  ],
  durationPreset: [...EXPLAINER_CARD_LENGTHS],
  swapMode: ["character", "object", "relight", "colorfix"],
  objectEditMode: ["change", "add", "remove"],
  voicePreset: ["alan", "cathy", "yu", "una", "brian", "bella"],
  voiceSource: ["default", "character", "clone"],
};

// Checks one value against the catalog's param spec. Returns an error or null.
function toolParamValueError(modelId: string, param: CanvasToolParamSpec, val: unknown): string | null {
  const where = `toolParams.${param.key} on "${modelId}"`;
  if (param.kind === "enum") {
    return typeof val === "string" && param.values?.includes(val)
      ? null
      : `Invalid value ${JSON.stringify(val)} for ${where}. Allowed: ${(param.values ?? []).join(", ")}.`;
  }
  if (param.kind === "boolean") return typeof val === "boolean" ? null : `${where} must be true or false.`;
  if (param.kind === "string") return typeof val === "string" ? null : `${where} must be a string.`;
  if (typeof val !== "number" || !Number.isFinite(val)) return `${where} must be a number.`;
  if ((param.min !== undefined && val < param.min) || (param.max !== undefined && val > param.max)) {
    return `${where} must be between ${param.min ?? "-∞"} and ${param.max ?? "∞"}.`;
  }
  return null;
}

// Keys the assistant may set: the catalog spec's toolParams, else the Scro tool list above.
export function agentToolParamKeys(g: Pick<CanvasAgentWorkingGraph, "catalog">, modelId: string): readonly string[] | undefined {
  const spec = findCanvasModel(modelId, g.catalog);
  const keys = spec?.toolParams?.map(p => p.key) ?? TOOL_PARAMS_ALLOWED_KEYS[modelId];
  return supportsImageRoles(spec) ? [...(keys ?? []), 'imageReferenceRoles'] : keys;
}

export function validateToolParamsForModel(
  g: CanvasAgentWorkingGraph,
  modelId: string,
  toolParams?: Record<string, unknown>,
): string | null {
  if (!toolParams) return null;
  if (modelId === 'scro:explainer-video' && toolParams.duration !== undefined &&
    (typeof toolParams.duration !== 'number' || ![15, 30, 45, 60].includes(toolParams.duration))) {
    return 'Explainer Video duration must be 15, 30, 45 or 60 seconds.';
  }
  if (modelId === PIXEL_EXPLAINER_ID && toolParams.duration !== undefined &&
    (typeof toolParams.duration !== 'number' || ![20, 45, 60, 90].includes(toolParams.duration))) {
    return '8-bit Explainer duration must be 20, 45, 60 or 90 seconds.';
  }
  if (modelId === 'scro:tts') {
    const errors = ttsParameterIssues(toolParams);
    if (errors.length) return errors.join(' ');
  }
  const spec = findCanvasModel(modelId, g.catalog);
  if (supportsImageRoles(spec) && Object.hasOwn(toolParams, 'imageReferenceRoles')) {
    const { imageReferenceRoles, ...rest } = toolParams;
    if (!validImageRoles(imageReferenceRoles)) return 'Invalid image reference roles. Use at most one background.';
    toolParams = rest;
  }
  const specParams = spec?.toolParams;
  if (specParams) {
    for (const [key, val] of Object.entries(toolParams)) {
      const param = specParams.find((p) => p.key === key);
      if (!param) {
        return `Invalid toolParams key "${key}" for "${modelId}". Allowed: ${specParams.map((p) => p.key).join(", ") || "(none)"}.`;
      }
      const error = toolParamValueError(modelId, param, val);
      if (error) return error;
    }
    return null;
  }
  const allowed = TOOL_PARAMS_ALLOWED_KEYS[modelId];
  if (!allowed) {
    return Object.keys(toolParams).length > 0
      ? `Model "${modelId}" does not accept toolParams.`
      : null;
  }
  for (const [key, val] of Object.entries(toolParams)) {
    if (!allowed.includes(key)) {
      return `Invalid toolParams key "${key}" for "${modelId}". Allowed: ${allowed.join(", ") || "(none)"}.`;
    }
    if (key === STYLE_TRANSFER_IMAGE_MODEL_KEY) {
      const id = typeof val === "string" ? val.trim() : "";
      if (!styleTransferImageModels(g.catalog).some((model) => model.id === id)) {
        return `Invalid toolParams.imageModelId "${String(val)}". Pick an image model that accepts a reference image.`;
      }
    }
    if (key === "characterId" && typeof val === "string" && val.trim()) {
      if (!g.characters.some((c) => c.id === val.trim())) {
        return `Unknown characterId "${val}". Call list_assets() and use an exact id from characters.`;
      }
    }
    const enumValues = TOOL_PARAM_ENUMS[key];
    if (enumValues && typeof val === "string" && !enumValues.includes(val)) {
      return `Invalid value "${val}" for toolParams.${key}. Allowed: ${enumValues.join(", ")}.`;
    }
  }
  return null;
}

export function agentModels(g: CanvasAgentWorkingGraph): CanvasModelSpec[] {
  return g.catalog.filter(
    (spec) =>
      spec.provider !== "mentalok" &&
      spec.available !== false &&
      !spec.hiddenInSidebar &&
      !isDirectorModel(spec.id) &&
      !SCRO_GROUP_MODEL_IDS.includes(spec.id),
  );
}

// Shared by node creation, model listings and quotes so planned and built prices match.
// New image nodes take the cheapest resolution; equal prices keep the usual default.
export function agentDefaultResolution(spec: CanvasModelSpec): CanvasResolution | undefined {
  if (!spec.supportsResolution) return undefined;
  const { resolutions = ['1k', '2k', '4k'], defaultResolution = '2k' } = modelRestrictions(spec);
  if (spec.category !== 'image' || spec.basePriceUsd === null) return defaultResolution;
  try {
    const cost = (resolution: CanvasResolution) => estimateCanvasModelCostUsd(spec, { resolution });
    return (['1k', '2k', '4k'] as const).filter(r => resolutions.includes(r))
      .reduce<CanvasResolution>((best, r) => cost(r) < cost(best) ? r : best, defaultResolution);
  } catch {
    return defaultResolution; // Unpriced models are reported by the quote itself.
  }
}

// One short line per model so the chat prompt stays small.
export function canvasAgentModelLine(spec: CanvasModelSpec): string {
  const ports = spec.inputs
    .map((port) => {
      const required = port.required ? "*" : "";
      const many = port.multiple ? `x${port.maxConnections}` : "";
      return `${port.id}${required}:${port.type}${many}`;
    })
    .join(",");
  // Text models show the per-million rate. Other nodes show one run at the default length.
  if (spec.category === "text") {
    return `${spec.id} | ${spec.name} | ${spec.output.type} | ${ports} | ${formatTextTokenRate(canvasTextUserRates(spec.id), false)}`;
  }
  if (isPlannerCard(spec.id)) return `${spec.id} | ${spec.name} | planner | ${spec.agentHint}`;
  if (spec.basePriceUsd === null) return [`${spec.id} | ${spec.name} | ${spec.output.type} | ${ports} | unpriced`, ...modelRestrictions(spec).hints].join(' | ');
  // Match the resolution assigned by add_model_node rather than a provider's default.
  const resolution = agentDefaultResolution(spec);
  const cost = estimateCanvasModelCostUsd(spec, { resolution });
  const seconds = spec.output.type === "video" ? spec.defaultDurationSeconds : undefined;
  const price = seconds ? `${cost}/${seconds}s` : String(cost);
  const hints = modelRestrictions(spec).hints;
  if (resolution) hints.push(`quoted at ${resolution}`);
  if (motionOutputType(spec.id)) {
    hints.push(`ratios: ${spec.presets.join('/')}`);
    if (seconds) hints.push(`${spec.minDurationSeconds}–${spec.maxDurationSeconds} whole seconds`);
  }
  return [`${spec.id} | ${spec.name} | ${spec.output.type} | ${ports} | $${price}`, ...hints].join(' | ');
}

function clip(text: string | undefined): string | undefined {
  if (!text) return undefined;
  return text.length > TEXT_PREVIEW ? `${text.slice(0, TEXT_PREVIEW)}…` : text;
}

export function clampDuration(spec: CanvasModelSpec, seconds?: number): number | undefined {
  // Audio-driven avatars and source-length edits must not receive a default duration.
  if (spec.output.type !== "video" || spec.supportsDuration === false) return undefined;
  const fallback = spec.defaultDurationSeconds ?? spec.minDurationSeconds;
  if (seconds === undefined || !Number.isFinite(seconds)) return fallback;
  const min = spec.minDurationSeconds ?? 1;
  const max = spec.maxDurationSeconds ?? min;
  const requested = Math.min(max, Math.max(min, Math.round(seconds)));
  const allowed = modelRestrictions(spec).durations;
  return allowed?.length ? allowed.reduce((best, value) => Math.abs(value - requested) < Math.abs(best - requested) ? value : best) : requested;
}

// New nodes go to the right of everything already on the canvas.
function nextPosition(g: CanvasAgentWorkingGraph): { x: number; y: number } {
  if (g.nodes.length === 0) return { x: 0, y: 0 };
  const maxX = Math.max(...g.nodes.map((n) => n.position.x));
  const minY = Math.min(...g.nodes.map((n) => n.position.y));
  return { x: maxX + COLUMN_GAP, y: minY };
}

export function addNode(
  g: CanvasAgentWorkingGraph,
  type: CanvasNode["type"],
  data: CanvasNodeData,
): CanvasAgentToolResult {
  if (hasDirectorIntent(data)) return { error: DIRECTOR_ERROR };
  if (g.addedNodes >= CANVAS_AGENT_MAX_ADDED_NODES) {
    return { error: `Node limit reached: at most ${CANVAS_AGENT_MAX_ADDED_NODES} new nodes per message.` };
  }
  const node: CanvasNode = {
    id: `${type}-${g.nextId()}`,
    type,
    position: nextPosition(g),
    data: { ...data },
  };
  node.data.label = nodeLabel(g, node);
  g.nodes.push(node);
  g.addedNodes += 1;
  g.ops.push({ kind: "add_node", node });
  return { ok: true, nodeId: node.id };
}

// Length, sound, and size of the node's current file, in the shape get_canvas returns.
export function describeMedia(node: CanvasNode) {
  const meta = currentMediaMeta(node);
  if (!meta) return undefined;
  return {
    ...(meta.durationSec !== undefined ? { durationSec: meta.durationSec } : {}),
    ...(meta.hasAudio !== undefined ? { hasAudio: meta.hasAudio } : {}),
    ...(meta.width && meta.height ? { width: meta.width, height: meta.height } : {}),
  };
}

export function describeNode(g: CanvasAgentWorkingGraph, node: CanvasNode, full = false) {
  const text = full ? (value?: string) => value : clip;
  // Only editable model parameters belong in chat; provider/planner payloads may contain secrets.
  const allowed = new Set(agentToolParamKeys(g, node.data.modelId ?? '') ?? []);
  const params = Object.fromEntries(Object.entries(node.data.toolParams ?? {}).filter(([key]) => allowed.has(key)));
  const runtime = runtimeDiagnosis(node);
  const plan = readDirectorPlan(node);
  const spec = node.data.modelId ? findCanvasModel(node.data.modelId, g.catalog) : undefined;
  const kind = templateKind(spec);
  if (kind) {
    const field = kind === 'avatar' ? 'avatarTemplate' : 'promptTemplate';
    const key = node.data.toolParams?.[field];
    if (kind === 'avatar' && spec) {
      const motionModel = spec.id === 'scro:talking-head-clip' ? 'heygen/heygen-avatar-6' : spec.providerModelId;
      params.expressiveness = avatarLevel(motionModel, key, params.expressiveness)
        ?? (motionModel === 'heygen/avatar-iv' ? 'low' : 'default');
    }
    if (key && templates[kind].some(group => group.items.some(item => item.key === key))) params[field] = key;
    if (node.data.toolParams?.promptEdited === true) params.promptEdited = true;
  }
  const groupId = g.groups.find((gr) => gr.memberIds.includes(node.id))?.id;
  const media = describeMedia(node);
  return {
    id: node.id,
    type: node.type,
    ...(node.data.label ? { label: node.data.label } : {}),
    ...(runtime.stage !== 'idle' ? { runtime } : {}),
    ...(groupId ? { groupId } : {}),
    ...(media ? { media } : {}),
    ...(node.type === "prompt" || (full && node.data.text !== undefined) ? { text: text(node.data.text) } : {}),
    ...(full && plan ? { plannedClips: plan.clips.map(c => ({ clipNumber: c.clipNumber, framePrompt: c.framePrompt, videoPrompt: c.videoPrompt, spokenLine: c.spokenLine, durationSeconds: c.durationSeconds })) } : {}),
    ...(node.type === "media"
      ? { mediaKind: node.data.mediaKind, name: node.data.fileName ?? node.data.label }
      : {}),
    ...(node.type === "character"
      ? {
          name: node.data.label,
          characterId: node.data.characterId,
          status: node.data.status ?? "idle",
          hasOutput: Boolean(node.data.outputUrl),
          ...(isOutputStale(node.data) ? { outdated: true } : {}),
        }
      : {}),
    // Stored clip text is editable directly through update_director_clips.
    ...(isExplainerDirectorNode(node)
      ? {
          director: {
            params: directorParams(node),
            textStyle: directorTextStyle(node),
            planStatus: readPlannerParams(node).planStatus ?? "idle",
            clips: plan?.clips.length ?? 0,
            outputs: "clip-<n>-frame | clip-<n>-motion | clip-<n>-voice (text)",
            needsReplan: directorNeedsReplan(node),
          },
        }
      : {}),
    // Talking Head transcript edits also update stored clips without replanning.
    ...(isTalkingHeadDirectorNode(node)
      ? {
          director: {
            params: talkingHeadDirectorParams(node),
            planStatus: readPlannerParams(node).planStatus ?? "idle",
            clips: plan?.clips.length ?? 0,
            outputs: "clip-1-frame (shared opening still) | clip-<n>-motion | clip-<n>-voice (text)",
            needsReplan: directorNeedsReplan(node),
          },
        }
      : {}),
    // A Setting's `{{key}}` vars: change these only through update_settings.
    ...(node.type === "settings" ? { vars: settingsVars(node.data.settings) } : {}),
    ...(node.type === "model"
      ? {
          modelId: node.data.modelId,
          modelName: spec?.name,
          output: spec?.output.type,
          prompt: text(node.data.prompt),
          aspectRatio: node.data.aspectRatio,
          durationSeconds: node.data.durationSeconds,
          ...(motionOutputType(node.data.modelId ?? '')
            ? { motion: motionSummary(node.data, full), toolParams: motionParamPreview(params) }
            : node.data.modelId === SEQUENCE_MODEL_ID
            ? { timeline: describeSequence(g, node.id) }
            : node.data.toolParams
              ? { toolParams: params }
              : {}),
          status: node.data.status ?? "idle",
          hasOutput: Boolean(node.data.outputUrl),
          // The preview predates an input change; Run regenerates it.
          ...(isOutputStale(node.data) ? { outdated: true } : {}),
        }
      : {}),
  };
}
// Handlers that other handlers call to wire what they just added.
export type CanvasAgentLinkHandlers = {
  connect: (
    g: CanvasAgentWorkingGraph,
    input: { sourceId: string; sourcePort?: string; targetId: string; targetPort: string },
  ) => CanvasAgentToolResult;
  add_media_node: (g: CanvasAgentWorkingGraph, input: { assetId: string }) => CanvasAgentToolResult;
};
