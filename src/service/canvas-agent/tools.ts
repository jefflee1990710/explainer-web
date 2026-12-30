// Tool registry for the Scro canvas agent. Each handler edits an in-memory working
// graph and logs an op; errors go back to the model as { error } instead of throwing.
// Execution tools record requests only; the authenticated UI must confirm before any spending.

import { tool, type ToolSet } from "ai";
import { updateDirectorClips, updateDirectorClipsSchema } from "./clip-tools";
import { creativeTools } from './creative-tools';
import { inspectOutputTools } from './inspect-output';
import { sceneTools } from './scene-tools';
import { workflowTools } from './workflow-tools';
import { detachDirector, directorDeletionError } from "./detach-director";
import { GROUP_ESTIMATED_SIZE, layoutGroupByDepth } from '@/service/canvas/core/group-layout';
import { executionRequestSchema, requestExecution, executionStatus } from './execution-request';
import { z } from "zod";
import type {
  CanvasEdge,
  CanvasGroupColor,
  CanvasNodeData,
} from "@/model/canvas";
import { canvasAspectRatioSchema } from "@/model/canvas";
import { scdlTools } from './scdl-tools';
import { nodeRestrictionIssues } from '@/service/canvas/core/model-restrictions';
import { avatarLevel } from '@/service/canvas/core/avatar-motion';
import { templateKind, templates, combinePrompt } from '@/service/canvas/core/prompt-templates';
import { readConnectedPromptText, computeExecutionWaves, validateEdgeConnection } from "@/service/canvas/core/graph";
import { characterOutfitPort, libraryAssetNodeDraft } from "@/service/canvas/core/character-node";
import { isExplainerPlannerNode } from "@/service/canvas/directors/explainer-planner";
import { DIRECTOR_ERROR, isPlanningModel } from './director-policy';
import { findCanvasModel } from "@/service/canvas/catalog/model-catalog";
import { motionOutputType } from '@/service/canvas/catalog/motion-models';
import { prepareMotionPatch } from './motion';
import { isGenerationInputPatch } from "@/service/canvas/core/stale-outputs";
import {
  updateSettings,
  updateSettingsSchema,
  type UpdateSettingsInput,
} from "@/service/canvas-agent/settings-tool";
import {
  type BatchAddNodeItem,
  type BatchUpdateNodeItem,
  templateEdit,
  batchDeleteNodesSchema,
  batchUpdateNodesSchema,
  createBatchAddNodesSchema,
  runBatchAddNodes,
  runBatchDeleteNodes,
  runBatchUpdateNodes,
} from "@/service/canvas-agent/batch-tools";
import {
  type UpdateExplainerSettingsInput,
  updateExplainerDirector,
  updateExplainerSettingsSchema,
} from "@/service/canvas-agent/explainer-director-tool";
import {
  DIRECTOR_CHARACTER_HANDLE,
  isPlanDirectorNode,
  parseDirectorHandle,
} from "@/service/canvas/directors/explainer-director";
import {
  deleteGroup,
  describeGroups,
  groupIdSchema,
  groupNodes,
  groupNodesSchema,
  type ReplaceGroupInput,
  replaceGroup,
  type UpdateGroupNodesInput,
  ungroup,
  updateGroup,
  updateGroupNodes,
  updateGroupNodesSchema,
  updateGroupSchema,
} from "@/service/canvas-agent/group-tools";
import { AVAILABLE_SCRO_GROUP_TOOLS, type ScroGroupToolInput } from "@/service/canvas-agent/scro-group-tool";
import { nodeLabelSchema } from './node-label';
import { addModelNode, type AddModelNodeInput } from "@/service/canvas-agent/model-node-tool";
import { EDIT_TOOL_DESCRIPTIONS, EDIT_TOOL_HANDLERS, EDIT_TOOL_SCHEMAS } from "@/service/canvas-agent/edit-tools";
import { SEQUENCE_TOOL_DESCRIPTIONS, SEQUENCE_TOOL_HANDLERS, SEQUENCE_TOOL_SCHEMAS } from "@/service/canvas-agent/sequence-tools";
import {
  SMART_EDIT_TOOL_DESCRIPTIONS,
  SMART_EDIT_TOOL_HANDLERS,
  SMART_EDIT_TOOL_SCHEMAS,
} from "@/service/canvas-agent/smart-edit-tools";
import { addScroGroup } from "@/service/canvas-agent/scro-group-handler";
import { commitSwapDirectorGroups, edgeTouchesSwapDirector } from "@/service/canvas-agent/swap-group-sync";
import {
  addNode,
  CANVAS_AGENT_MAX_ADDED_NODES,
  CANVAS_AGENT_MAX_QUESTION_OPTIONS,
  clampDuration,
  describeNode,
  EXPLAINER_REQUEST,
  agentModels,
  canvasAgentModelLine,
  markStale,
  NODE_HEIGHT,
  ROW_GAP,
  TALKING_HEAD_WORDS,
  validateToolParamsForModel,
  type CanvasAgentToolResult,
  type CanvasAgentWorkingGraph,
} from "@/service/canvas-agent/working-graph";

export const CANVAS_AGENT_TOOL_HANDLERS = {
  detach_director: detachDirector,
  update_director_clips: updateDirectorClips,
  request_execution: requestExecution,
  get_execution_status: executionStatus,
  get_canvas(g: CanvasAgentWorkingGraph): CanvasAgentToolResult {
    return {
      groups: describeGroups(g),
      nodes: g.nodes.map((n) => describeNode(g, n)),
      edges: g.edges.map((e) => ({
        id: e.id,
        sourceId: e.source,
        ...(e.sourceHandle && e.sourceHandle !== "output" ? { sourcePort: e.sourceHandle } : {}),
        targetId: e.target,
        targetPort: e.targetHandle,
      })),
    };
  },

  save_remaining_work(g: CanvasAgentWorkingGraph, input: { remaining: string[] }): CanvasAgentToolResult {
    g.remainingWork = [...input.remaining];
    return { ok: true, remaining: g.remainingWork };
  },

  get_node_detail(g: CanvasAgentWorkingGraph, input: { nodeId: string }): CanvasAgentToolResult {
    const node = g.nodes.find(n => n.id === input.nodeId);
    if (!node) return { error: `Unknown node: ${input.nodeId}` };
    const spec = node.data.modelId ? findCanvasModel(node.data.modelId, g.catalog) : undefined;
    return { ...describeNode(g, node, true), position: node.position, label: node.data.label,
      referenceOrder: g.edges.filter(e => e.target === node.id && e.targetHandle === 'refImages')
        .map((e, i) => ({ input: `Input image ${i + 1}`, sourceId: e.source, label: g.nodes.find(n => n.id === e.source)?.data.label })),
      inputs: spec?.inputs, negativePrompt: node.data.negativePrompt, resolution: node.data.resolution,
      seed: node.data.seed, edges: g.edges.filter(e => e.target === node.id || e.source === node.id) };
  },

  list_models(g: CanvasAgentWorkingGraph): CanvasAgentToolResult {
    // id | name | output | ports (* required, xN max) | price
    return { models: agentModels(g).map(canvasAgentModelLine) };
  },

  list_assets(g: CanvasAgentWorkingGraph): CanvasAgentToolResult {
    return {
      assets: g.assets.slice(0, 40).map((a) => ({
        id: a.id,
        name: a.name,
        mediaKind: a.mediaKind,
        source: a.source,
      })),
      characters: g.characters.slice(0, 40).map((c) => ({
        id: c.id,
        name: c.name,
      })),
    };
  },

  add_prompt_node(g: CanvasAgentWorkingGraph, input: { text: string; label?: string }): CanvasAgentToolResult {
    return addNode(g, "prompt", { label: input.label, text: input.text });
  },

  add_model_node(g: CanvasAgentWorkingGraph, input: AddModelNodeInput): CanvasAgentToolResult {
    return addModelNode(g, CANVAS_AGENT_TOOL_HANDLERS, input);
  },

  add_media_node(g: CanvasAgentWorkingGraph, input: { assetId: string; label?: string }): CanvasAgentToolResult {
    const asset = g.assets.find((a) => a.id === input.assetId);
    if (!asset) return { error: `Unknown asset "${input.assetId}". Call list_assets first.` };
    const draft = libraryAssetNodeDraft(asset);
    return addNode(g, draft.type, { ...draft.data, label: input.label?.trim() || draft.data.label });
  },

  add_scro_group(g: CanvasAgentWorkingGraph, input: ScroGroupToolInput): CanvasAgentToolResult {
    return addScroGroup(g, input);
  },

  update_node(
    g: CanvasAgentWorkingGraph,
    input: BatchUpdateNodeItem,
  ): CanvasAgentToolResult {
    const node = g.nodes.find((n) => n.id === input.nodeId);
    if (!node) return { error: `Node "${input.nodeId}" does not exist.` };
    const patch: Partial<CanvasNodeData> = {};

    if (input.text !== undefined) {
      if (node.type !== "prompt") return { error: "Only prompt nodes have text. Use prompt for model nodes." };
      patch.text = input.text;
    }
    if (
      input.template ||
      input.prompt !== undefined ||
      input.aspectRatio !== undefined ||
      input.durationSeconds !== undefined ||
      input.toolParams !== undefined
    ) {
      if (node.type !== "model") return { error: "prompt, aspectRatio, durationSeconds and toolParams only apply to model nodes." };
      const spec = node.data.modelId ? findCanvasModel(node.data.modelId, g.catalog) : undefined;
      // Generic updates must not change planning inputs, including through a batch.
      if (isPlanningModel(node.data.modelId)) return { error: DIRECTOR_ERROR };
      if (spec?.id === 'scro:explainer-video' && (input.aspectRatio !== undefined || input.durationSeconds !== undefined)) {
        return { error: 'Use toolParams.aspectRatio and toolParams.duration for the Explainer Video planning card.' };
      }
      if (input.prompt !== undefined) patch.prompt = input.prompt;
      if (input.aspectRatio !== undefined) {
        if (!spec?.supportsAspectRatio) return { error: "This model does not take an aspect ratio." };
        patch.aspectRatio = input.aspectRatio;
      }
      if (input.durationSeconds !== undefined) {
        if (!spec || spec.output.type !== "video") return { error: "Only video models have a duration." };
        if (spec.supportsDuration === false) return { error: 'This model follows its source duration.' };
        patch.durationSeconds = motionOutputType(spec.id) ? input.durationSeconds : clampDuration(spec, input.durationSeconds);
      }
      if (input.toolParams !== undefined) {
        const paramError = validateToolParamsForModel(
          g,
          spec?.id ?? node.data.modelId ?? "",
          input.toolParams,
        );
        if (paramError) return { error: paramError };
        patch.toolParams = input.toolParams;
      }
      if (input.template) {
        if (input.prompt !== undefined) return { error: 'Use template or prompt in a single edit.' };
        const kind = templateKind(spec);
        const item = kind && templates[kind].flatMap(group => group.items).find(t => t.key === input.template?.key);
        if (!item) return { error: 'Incompatible template. Check search_prompt_library for this model.' };
        const connected = readConnectedPromptText(node.id, g.nodes, g.edges, g.catalog);
        const follows = connected !== undefined && node.data.toolParams?.promptEdited !== true;
        if (follows && !input.template.overrideConnected) return { error: 'Ask before overriding the connected prompt.' };
        // Talking Head prompt is the spoken transcript; templates only set motion.
        if (spec?.id === 'scro:talking-head-clip') {
          patch.toolParams = { expressiveness: avatarLevel('heygen/heygen-avatar-6', item.key),
            ...patch.toolParams, avatarTemplate: item.key };
        } else {
          patch.prompt = combinePrompt(follows ? connected : node.data.prompt ?? '', item.prompt, input.template.mode);
          if (patch.prompt.length > 4000) return { error: 'Combined prompt exceeds 4000 characters.' };
          patch.toolParams = { ...(kind === 'avatar' && { expressiveness: avatarLevel(spec!.providerModelId, item.key) }),
            ...patch.toolParams, [kind === 'avatar' ? 'avatarTemplate' : 'promptTemplate']: item.key,
            ...(follows && { promptEdited: true }) };
        }
      }
      const motionError = prepareMotionPatch(node.data, patch);
      if (motionError) return { error: motionError };
      if (patch.toolParams) patch.toolParams = { ...node.data.toolParams, ...patch.toolParams };
    }
    if (Object.keys(patch).length === 0) return { error: "Nothing to update." };

    const candidate = { ...node, data: { ...node.data, ...patch } };
    const spec = findCanvasModel(candidate.data.modelId ?? '', g.catalog);
    if (spec) {
      const restrictions = nodeRestrictionIssues(candidate, g.edges, spec, g.catalog, false);
      if (restrictions.length) return { error: restrictions.join(' | ') };
    }
    const changed = isGenerationInputPatch(node.data, patch);
    node.data = candidate.data;
    g.ops.push({ kind: "update_node", nodeId: node.id, patch });
    if (changed) markStale(g, [node.id]);
    return { ok: true, nodeId: node.id };
  },

  connect(
    g: CanvasAgentWorkingGraph,
    input: { sourceId: string; sourcePort?: string; targetId: string; targetPort: string },
  ): CanvasAgentToolResult {
    const sourceNode = g.nodes.find((n) => n.id === input.sourceId);
    const directorSource = sourceNode && isPlanDirectorNode(sourceNode);
    if (directorSource && !parseDirectorHandle(input.sourcePort)) {
      return {
        error: 'A Director only outputs clip text: pass sourcePort "clip-<n>-frame", "clip-<n>-motion", or "clip-<n>-voice" after it is planned (a Talking Head has only "clip-1-frame").',
      };
    }
    if (sourceNode && !directorSource && isExplainerPlannerNode(sourceNode)) {
      return {
        error: sourceNode.data.modelId === 'scro:explainer-video'
          ? 'Build the workflow on the card first. Connect from the resulting Sequence.'
          : 'An Explainer planning card has no output. Its expanded FFmpeg Concat node carries the final video.',
      };
    }
    const targetNode = g.nodes.find((n) => n.id === input.targetId);
    if (targetNode && isPlanDirectorNode(targetNode) && input.targetPort === DIRECTOR_CHARACTER_HANDLE) {
      return {
        error: "A Director has no character input. Set the character on the card with toolParams.characterId.",
      };
    }
    if (targetNode && isExplainerPlannerNode(targetNode)) {
      return {
        error: "An Explainer planning card takes no wires. Put the topic in its prompt; {{key}} values belong on a Prompt node.",
      };
    }
    const candidate = {
      source: input.sourceId,
      // Directors name clip outputs; some edit nodes have extra outputs (Split's "video-b").
      sourceHandle: input.sourcePort || "output",
      target: input.targetId,
      targetHandle: input.targetPort,
    };
    const check = validateEdgeConnection(g.nodes, g.edges, candidate, g.catalog, {
      allowReplaceSingle: true,
    });
    if (!check.valid) return { error: check.reason };

    // A single-input port holds one edge, so the old one is removed first.
    const target = g.nodes.find((n) => n.id === input.targetId);
    const spec = target?.data.modelId ? findCanvasModel(target.data.modelId, g.catalog) : undefined;
    const port = spec?.inputs.find((p) => p.id === input.targetPort);
    const outfitPort = target?.type === "character" ? characterOutfitPort(input.targetPort) : undefined;
    if ((port && !port.multiple) || (outfitPort && !outfitPort.multiple)) {
      for (const old of g.edges.filter(
        (e) => e.target === input.targetId && e.targetHandle === input.targetPort,
      )) {
        g.edges = g.edges.filter((e) => e.id !== old.id);
        g.ops.push({ kind: "remove_edge", edgeId: old.id });
      }
    }

    const edge: CanvasEdge = { id: `e-${g.nextId()}`, ...candidate };
    g.edges.push(edge);
    g.ops.push({ kind: "add_edge", edge });
    markStale(g, [edge.target]);
    commitSwapDirectorGroups(g, edgeTouchesSwapDirector(g, edge.source, edge.target));
    return { ok: true, edgeId: edge.id };
  },

  disconnect(g: CanvasAgentWorkingGraph, input: { edgeId: string }): CanvasAgentToolResult {
    const removed = g.edges.find((e) => e.id === input.edgeId);
    if (!removed) {
      return { error: `Edge "${input.edgeId}" does not exist.` };
    }
    g.edges = g.edges.filter((e) => e.id !== input.edgeId);
    g.ops.push({ kind: "remove_edge", edgeId: input.edgeId });
    markStale(g, [removed.target]);
    commitSwapDirectorGroups(g, false);
    return { ok: true };
  },

  delete_node(g: CanvasAgentWorkingGraph, input: { nodeId: string }, deleting?: ReadonlySet<string>): CanvasAgentToolResult {
    const node = g.nodes.find((n) => n.id === input.nodeId);
    if (!node) return { error: `Node "${input.nodeId}" does not exist.` };
    if (isPlanDirectorNode(node)) {
      const error = directorDeletionError(g, node, deleting);
      if (error) return { error };
    }
    if (node.data.status === "queued" || node.data.status === "running") {
      return { error: "This node is generating right now and cannot be deleted." };
    }
    const dependents = g.edges.filter(e => e.source === node.id).map(e => e.target);
    g.nodes = g.nodes.filter((n) => n.id !== node.id);
    g.edges = g.edges.filter((e) => e.source !== node.id && e.target !== node.id);
    g.ops.push({ kind: "remove_node", nodeId: node.id });
    markStale(g, dependents);
    return { ok: true };
  },

  replace_group(g: CanvasAgentWorkingGraph, input: ReplaceGroupInput): CanvasAgentToolResult {
    return replaceGroup(g, input, CANVAS_AGENT_MAX_ADDED_NODES);
  },

  update_group_nodes(g: CanvasAgentWorkingGraph, input: UpdateGroupNodesInput): CanvasAgentToolResult {
    return updateGroupNodes(g, CANVAS_AGENT_TOOL_HANDLERS, input);
  },

  group_nodes(
    g: CanvasAgentWorkingGraph,
    input: { nodeIds: string[]; title?: string; color?: CanvasGroupColor },
  ): CanvasAgentToolResult {
    return groupNodes(g, input);
  },

  update_group(
    g: CanvasAgentWorkingGraph,
    input: {
      groupId: string;
      title?: string;
      color?: CanvasGroupColor;
      collapsed?: boolean;
      memberIds?: string[];
    },
  ): CanvasAgentToolResult {
    return updateGroup(g, input);
  },

  ungroup(g: CanvasAgentWorkingGraph, input: { groupId: string }): CanvasAgentToolResult {
    return ungroup(g, input);
  },

  delete_group(g: CanvasAgentWorkingGraph, input: { groupId: string }): CanvasAgentToolResult {
    return deleteGroup(g, CANVAS_AGENT_TOOL_HANDLERS, input);
  },

  batch_delete_nodes(
    g: CanvasAgentWorkingGraph,
    input: { nodeIds: string[] },
  ): CanvasAgentToolResult {
    return runBatchDeleteNodes(g, CANVAS_AGENT_TOOL_HANDLERS, input);
  },

  batch_update_nodes(
    g: CanvasAgentWorkingGraph,
    input: { updates: BatchUpdateNodeItem[] },
  ): CanvasAgentToolResult {
    return runBatchUpdateNodes(g, CANVAS_AGENT_TOOL_HANDLERS, input);
  },

  batch_add_nodes(
    g: CanvasAgentWorkingGraph,
    input: { nodes: BatchAddNodeItem[] },
  ): CanvasAgentToolResult {
    return runBatchAddNodes(g, CANVAS_AGENT_TOOL_HANDLERS, input);
  },

  update_explainer_settings(g: CanvasAgentWorkingGraph, input: UpdateExplainerSettingsInput): CanvasAgentToolResult {
    return updateExplainerDirector(g, input);
  },

  update_settings(g: CanvasAgentWorkingGraph, input: UpdateSettingsInput): CanvasAgentToolResult {
    return updateSettings(g, input);
  },

  ask_user(
    g: CanvasAgentWorkingGraph,
    input: { question: string; options: string[]; allowMultiple?: boolean; allowOther?: boolean },
  ): CanvasAgentToolResult {
    if (g.question) return { error: "You already asked a question this turn. Stop and reply." };
    const question = input.question.trim();
    const labels = [...new Set(input.options.map((o) => o.trim()).filter(Boolean))].slice(
      0,
      CANVAS_AGENT_MAX_QUESTION_OPTIONS,
    );
    if (!question) return { error: "question is empty." };
    if (labels.length < 2) return { error: "Give at least 2 different options." };
    // An explainer request already specifies the format.
    if (
      EXPLAINER_REQUEST.test(g.userMessage) &&
      !TALKING_HEAD_WORDS.test(g.userMessage) &&
      labels.some((label) => TALKING_HEAD_WORDS.test(label))
    ) {
      return {
        error:
          'The user asked for an explainer. Build and wire ordinary prompt, image, video and voice nodes directly.',
      };
    }
    g.question = {
      question,
      options: labels.map((label, i) => ({ id: `opt-${i + 1}`, label })),
      allowMultiple: input.allowMultiple ?? false,
      allowOther: input.allowOther ?? true,
    };
    return { ok: true, note: "The question is shown to the user. End your turn now with one short sentence." };
  },

  arrange_layout(g: CanvasAgentWorkingGraph, input: {groupId?:string} = {}): CanvasAgentToolResult {
    const group = input.groupId ? g.groups.find(group => group.id === input.groupId) : undefined;
    if (input.groupId && !group) return {error: 'Unknown group'};
    const nodes = group ? g.nodes.filter(n => group.memberIds.includes(n.id)) : g.nodes;
    if (nodes.length === 0) return { ok: true, moved: 0 };
    try {
      computeExecutionWaves(nodes, g.edges.filter(e => nodes.some(n=>n.id===e.source) && nodes.some(n=>n.id===e.target)));
    } catch {
      return { error: "The graph has a cycle and cannot be arranged." };
    }
    g.fitViewNodeIds = nodes.map(n => n.id);
    // Fit the actual cards, not an invisible collapsed group.
    for (const frame of g.groups) {
      if (frame.collapsed && frame.memberIds.some(id => g.fitViewNodeIds!.includes(id))) {
        frame.collapsed = false;
        g.ops.push({kind:'update_group',groupId:frame.id,patch:{collapsed:false}});
      }
    }

    // Reuse the editor's depth layout for every edge, including settings and media chains.
    const others = group ? g.nodes.filter(n => !group.memberIds.includes(n.id)) : [];
    const originX = Math.min(...nodes.map((n) => n.position.x));
    const originY = others.length ? Math.max(...others.map(n => n.position.y + Math.max(NODE_HEIGHT[n.type], GROUP_ESTIMATED_SIZE[n.type].height))) + ROW_GAP : Math.min(...nodes.map((n) => n.position.y));
    const positions = layoutGroupByDepth({nodeIds:nodes.map(n=>n.id),edges:g.edges,origin:{x:originX,y:originY},sizeOf:id=>GROUP_ESTIMATED_SIZE[nodes.find(n=>n.id===id)!.type]});
    let moved = 0;
    for (const node of nodes) {
      const position = positions.get(node.id)!;
      if (position.x === node.position.x && position.y === node.position.y) continue;
      node.position = position;
      g.ops.push({ kind: "move_node", nodeId: node.id, position });
      moved += 1;
    }
    return { ok: true, moved };
  },
};

import { BEAT_TOOL_SCHEMAS, BEAT_TOOL_DESCRIPTIONS, BEAT_TOOL_HANDLERS } from './beat-sync-tools';
import { HIGHLIGHT_TOOL_SCHEMAS, HIGHLIGHT_TOOL_DESCRIPTIONS, HIGHLIGHT_TOOL_HANDLERS } from './highlight-tools';
import { CUE_TOOL_SCHEMAS, CUE_TOOL_DESCRIPTIONS, CUE_TOOL_HANDLERS } from './cue-tools';
import { PUNCH_TOOL_SCHEMAS, PUNCH_TOOL_DESCRIPTIONS, PUNCH_TOOL_HANDLERS } from './punch-tools';

const empty = z.object({});
const aspectRatio = canvasAspectRatioSchema.describe("Frame shape, e.g. 9:16 for vertical video.");

// Edit tools (trim_clip, split_clip, add_bgm, ...) bound to one working graph.
function buildEditTools(g: CanvasAgentWorkingGraph): ToolSet {
  const schemas: Record<string, z.ZodType> = {
    ...EDIT_TOOL_SCHEMAS, ...SEQUENCE_TOOL_SCHEMAS, ...SMART_EDIT_TOOL_SCHEMAS,
    ...HIGHLIGHT_TOOL_SCHEMAS, ...PUNCH_TOOL_SCHEMAS, ...CUE_TOOL_SCHEMAS, ...BEAT_TOOL_SCHEMAS,
  };
  const descriptions: Record<string, string> = {
    ...EDIT_TOOL_DESCRIPTIONS, ...SEQUENCE_TOOL_DESCRIPTIONS, ...SMART_EDIT_TOOL_DESCRIPTIONS,
    ...HIGHLIGHT_TOOL_DESCRIPTIONS, ...PUNCH_TOOL_DESCRIPTIONS, ...CUE_TOOL_DESCRIPTIONS, ...BEAT_TOOL_DESCRIPTIONS,
  };
  const handlers: Record<string, unknown> = {
    ...EDIT_TOOL_HANDLERS, ...SEQUENCE_TOOL_HANDLERS, ...SMART_EDIT_TOOL_HANDLERS,
    ...HIGHLIGHT_TOOL_HANDLERS, ...PUNCH_TOOL_HANDLERS, ...CUE_TOOL_HANDLERS, ...BEAT_TOOL_HANDLERS,
  };
  const entries = Object.keys(schemas).map((name) => [
    name,
    tool({
      description: descriptions[name],
      inputSchema: schemas[name] as z.ZodType<Record<string, unknown>>,
      execute: async (input: Record<string, unknown>) =>
        (handlers[name] as (g: CanvasAgentWorkingGraph, h: typeof CANVAS_AGENT_TOOL_HANDLERS, i: unknown) => CanvasAgentToolResult | Promise<CanvasAgentToolResult>)(
          g,
          CANVAS_AGENT_TOOL_HANDLERS,
          input,
        ),
    }),
  ]);
  return Object.fromEntries(entries) as ToolSet;
}

// AI SDK tool set bound to one working graph.
export function buildCanvasAgentTools(g: CanvasAgentWorkingGraph): ToolSet {
  const H = CANVAS_AGENT_TOOL_HANDLERS;
  return {
    ...buildEditTools(g),
    ...scdlTools(g),
    ...creativeTools(g),
    ...sceneTools(g),
    ...workflowTools(g),
    ...inspectOutputTools(g),
    request_execution: tool({ description: 'Request running or rerunning ONLY the listed model nodes (no implicit upstream/downstream). Never executes. The UI shows a server-authoritative quote and requires a human confirmation. Use rerun to regenerate completed nodes.', inputSchema: executionRequestSchema, execute: async input => requestExecution(g, input) }),
    get_execution_status: tool({ description: 'Inspect actual recorded queued/running/completed/failed state and sanitized diagnosis. Never polls providers or starts work.', inputSchema: z.object({nodeIds: z.array(z.string()).optional()}), execute: async input => executionStatus(g, input) }),
    get_canvas: tool({
      description: "Read every group, node, and edge currently on the canvas. Nodes in a group carry its groupId.",
      inputSchema: empty,
      execute: async () => H.get_canvas(g),
    }),
    get_node_detail: tool({
      description: 'Read full editable text, connections, input ports and runtime diagnosis for a single node.',
      inputSchema: z.object({ nodeId: z.string() }),
      execute: async input => H.get_node_detail(g, input),
    }),
    save_remaining_work: tool({
      description: 'Record exact unfinished tasks, in the chat language, for a follow-up turn. Replace the checkpoint as work progresses.',
      inputSchema: z.object({ remaining: z.array(z.string().trim().min(1).max(240)).max(16) }),
      execute: async input => H.save_remaining_work(g, input),
    }),
    list_models: tool({
      description:
        "The system prompt already lists every model. Call this only when an add_model_node error says the id is unknown.",
      inputSchema: empty,
      execute: async () => H.list_models(g),
    }),
    list_assets: tool({
      description: "List the user's saved characters, products, and recent outputs that can become media nodes.",
      inputSchema: empty,
      execute: async () => H.list_assets(g),
    }),
    add_prompt_node: tool({
      description: "Add a prompt (text) node. Connect it to a model's prompt port.",
      inputSchema: z.object({ label: nodeLabelSchema, text: z.string().min(1).max(4000) }),
      execute: async (input) => H.add_prompt_node(g, input),
    }),
    add_model_node: tool({
      description:
        "Add one model, Scro tool, or FFmpeg node and wire it in the same call. modelId must be an exact id from the system prompt.",
      inputSchema: z.object({
        label: nodeLabelSchema,
        modelId: z.string(),
        prompt: z.string().max(4000).optional().describe("Inline prompt, only when you are not passing promptText."),
        promptText: z
          .string()
          .max(4000)
          .optional()
          .describe("English prompt. Creates a prompt node and connects it to this model's prompt port."),
        wires: z
          .array(z.object({ sourceId: z.string(), sourcePort: z.string().optional(), targetPort: z.string() }))
          .max(8)
          .optional()
          .describe(
            'Connections onto this new node. Example: [{ sourceId: "media-1", targetPort: "refImages" }].',
          ),
        aspectRatio: aspectRatio.optional(),
        durationSeconds: z.number().optional().describe("Video length in seconds."),
        toolParams: z
          .record(z.string(), z.unknown())
          .optional()
          .describe("Tool-specific parameters such as characterId, language, ffmpegTransition, ffmpegMixMode."),
      }),
      execute: async (input) => H.add_model_node(g, input),
    }),
    add_scro_group: tool({
      description:
        "Build a wired Life or Poster group.",
      inputSchema: z.object({
        tool: z.enum(AVAILABLE_SCRO_GROUP_TOOLS),
        characterId: z.string().optional().describe("From list_assets().characters."),
        productId: z.string().optional().describe("Product asset id from list_assets() (poster)."),
        prompt: z
          .string()
          .max(4000)
          .optional()
          .describe("life: scene. poster: design prompt."),
        aspectRatio: aspectRatio.optional(),
      }),
      execute: async (input) => H.add_scro_group(g, input),
    }),
    add_media_node: tool({
      description:
        "Add one asset from list_assets. A character asset becomes a character node. An outfit or any other file becomes a media node.",
      inputSchema: z.object({ label: nodeLabelSchema, assetId: z.string() }),
      execute: async (input) => H.add_media_node(g, input),
    }),
    update_node: tool({
      description: "Change a node: text for prompt nodes; prompt, aspectRatio, durationSeconds, toolParams for model/tool nodes.",
      inputSchema: z.object({
        nodeId: z.string(),
        text: z.string().max(4000).optional(),
        prompt: z.string().max(4000).optional(),
        template: templateEdit.optional(),
        aspectRatio: aspectRatio.optional(),
        durationSeconds: z.number().optional(),
        toolParams: z.record(z.string(), z.unknown()).optional(),
      }),
      execute: async (input) => H.update_node(g, input),
    }),
    connect: tool({
      description:
        "Connect a node's output to an input port. Types must match (text→prompt, image→startImage/endImage/refImages/image, audio→refAudio, video→video/videos). Multi-input ports (refImages, videos) append edges in order. A planned Explainer Director needs sourcePort clip-<n>-frame / clip-<n>-motion / clip-<n>-voice (text).",
      inputSchema: z.object({
        sourceId: z.string(),
        sourcePort: z
          .string()
          .optional()
          .describe('An Explainer Director\'s clip outputs, or a named extra output such as an ffmpeg:split\'s "video-b".'),
        targetId: z.string(),
        targetPort: z.string(),
      }),
      execute: async (input) => H.connect(g, input),
    }),
    disconnect: tool({
      description: "Remove an edge by id.",
      inputSchema: z.object({ edgeId: z.string() }),
      execute: async (input) => H.disconnect(g, input),
    }),
    delete_node: tool({
      description: "Delete one node and its edges. Prefer batch_delete_nodes when removing 2+ nodes.",
      inputSchema: z.object({ nodeId: z.string() }),
      execute: async (input) => H.delete_node(g, input),
    }),
    detach_director: tool({
      description: "Convert an existing Explainer or Talking Head Director to editable Prompt and Setting nodes. Preserve clip wiring and generated media without planning or running models. Use instead of deleting a Director whose work should stay.",
      inputSchema: z.object({ nodeId: z.string().min(1) }),
      execute: async (input) => H.detach_director(g, input),
    }),
    update_director_clips: tool({
      description: "Edit existing Explainer or Talking Head clip text directly, without calling the director or replanning. Read get_node_detail for full plannedClips first; submit all changed framePrompt, videoPrompt and spokenLine fields in one call. Keep other clips and wiring intact.",
      inputSchema: updateDirectorClipsSchema,
      execute: async (input) => H.update_director_clips(g, input),
    }),
    update_explainer_settings: tool({
      description:
        "Change on-screen text style without replanning. For topic, art style, background, text language or presenter changes, edit the existing clip text yourself with update_director_clips.",
      inputSchema: updateExplainerSettingsSchema.pick({ groupId: true, textStyle: true }),
      execute: async (input) => H.update_explainer_settings(g, input),
    }),
    update_settings: tool({
      description:
        "Change a Setting node's vars: the key-value pairs that fill {{key}} in every text field it is wired to (Prompt nodes and model or Director text fields). They apply when those nodes run. A node with no text field has no Setting input. Swap / Teleport section, mode, light look, mood, and grade live on their trim, render, and grade nodes; change those with update_group_nodes.",
      inputSchema: updateSettingsSchema,
      execute: async (input) => H.update_settings(g, input),
    }),
    update_group_nodes: tool({
      description:
        "Apply the same change to every model node of one group in one atomic step, optionally only members with an id role (voice, video, frame, mux, grade) or one modelId. Example: all clip videos to 6 seconds, or every voice to language yue.",
      inputSchema: updateGroupNodesSchema,
      execute: async (input) => H.update_group_nodes(g, input),
    }),
    group_nodes: tool({
      description: "Draw a titled frame around existing nodes. A node already in another group moves into the new one.",
      inputSchema: groupNodesSchema,
      execute: async (input) => H.group_nodes(g, input),
    }),
    update_group: tool({
      description:
        "Rename a group, change its frame color, collapse / expand it, or replace its memberIds after swapping a node for a new one.",
      inputSchema: updateGroupSchema,
      execute: async (input) => H.update_group(g, input),
    }),
    ungroup: tool({
      description: "Remove a group's frame and keep its nodes.",
      inputSchema: groupIdSchema,
      execute: async (input) => H.ungroup(g, input),
    }),
    delete_group: tool({
      description: "Delete a group and every node in it in one atomic step. Refuses while a member is generating.",
      inputSchema: groupIdSchema,
      execute: async (input) => H.delete_group(g, input),
    }),
    batch_delete_nodes: tool({
      description:
        "Delete multiple nodes and their edges in one atomic step (e.g. an entire expanded exp-<prefix>-* or th-<prefix>-* group before replacing it). Rolls back if any id is unknown or running.",
      inputSchema: batchDeleteNodesSchema,
      execute: async (input) => H.batch_delete_nodes(g, input),
    }),
    batch_update_nodes: tool({
      description:
        "Update multiple nodes in one atomic step (prompts, prompt-node text, aspectRatio, durationSeconds, toolParams across clips). Rolls back if any item fails.",
      inputSchema: batchUpdateNodesSchema,
      execute: async (input) => H.batch_update_nodes(g, input),
    }),
    batch_add_nodes: tool({
      description:
        "Add and wire multiple model, media, or prompt nodes in one atomic step. Give earlier items a key so later items in the same call can reference them in wires[].sourceId. Rolls back if any item or wire fails.",
      inputSchema: createBatchAddNodesSchema(CANVAS_AGENT_MAX_ADDED_NODES),
      execute: async (input) => H.batch_add_nodes(g, input),
    }),
    arrange_layout: tool({
      description: "Tidy the whole canvas, or just groupId, left to right without overlap and fit those nodes in view. Call once after building.",
      inputSchema: z.object({groupId:z.string().optional()}),
      execute: async input => H.arrange_layout(g, input),
    }),
    ask_user: tool({
      description:
        "Before editing, ask one unanswered question that materially affects the brief, such as audience or style. Use the chat language. Skip for clear requests or delegated choices. Ends the turn and discards provisional edits.",
      inputSchema: z.object({
        question: z.string().min(1).max(300),
        options: z.array(z.string().min(1).max(80)).min(2).max(CANVAS_AGENT_MAX_QUESTION_OPTIONS),
        allowMultiple: z.boolean().optional().describe("true when the user may pick more than one option."),
        allowOther: z
          .boolean()
          .optional()
          .describe("Show a free-text box for extra details. Defaults to true."),
      }),
      execute: async (input) => H.ask_user(g, input),
    }),
  };
}
