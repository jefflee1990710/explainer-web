// Canvas agent tools for editing members and managing group frames.
import { z } from "zod";
import {
  type CanvasAspectRatio,
  type CanvasGroup,
  type CanvasGroupColor,
  type CanvasNode,
  canvasAspectRatioSchema,
  canvasGroupColorSchema,
} from "@/model/canvas";
import { DIRECTOR_ERROR, isPlanningModel } from './director-policy';
import { renderDurationForTrim } from "@/service/canvas/scro-groups/section-sync";
import {
  defaultGroupColor,
  defaultGroupTitle,
  withGroup,
} from "@/service/canvas/core/groups";
import {
  type BatchSingleNodeHandlers,
  type BatchUpdateNodeItem,
  runBatchDeleteNodes,
  runBatchUpdateNodes,
} from "@/service/canvas-agent/batch-tools";
import type { CanvasAgentWorkingGraph } from "@/service/canvas-agent/working-graph";

type Result = Record<string, unknown>;
type Handlers = Pick<BatchSingleNodeHandlers<CanvasAgentWorkingGraph>, "delete_node" | "update_node">;

const MAX_GROUP_MEMBERS = 120;

// Keep the unregistered legacy handler fail-closed for older callers.
export type ReplaceGroupInput = { prompt: string } & Record<string, unknown>;
export const replaceGroup: (g: CanvasAgentWorkingGraph, input: ReplaceGroupInput, maxAddedNodes: number) => Result =
  () => ({ error: DIRECTOR_ERROR });

function membersOf(g: CanvasAgentWorkingGraph, group: CanvasGroup): CanvasNode[] {
  const ids = new Set(group.memberIds);
  return g.nodes.filter((n) => ids.has(n.id));
}

function removeGroup(g: CanvasAgentWorkingGraph, groupId: string) {
  g.groups = g.groups.filter((gr) => gr.id !== groupId);
  g.ops.push({ kind: "remove_group", groupId });
}

export type UpdateGroupNodesInput = {
  groupId: string;
  // Only members whose id contains "-<role>" (e.g. voice, video, frame, mux, concat, grade, silence, ref).
  role?: string;
  modelId?: string;
  prompt?: string;
  aspectRatio?: CanvasAspectRatio;
  durationSeconds?: number;
  toolParams?: Record<string, unknown>;
};

export function updateGroupNodes(
  g: CanvasAgentWorkingGraph,
  handlers: Handlers,
  input: UpdateGroupNodesInput,
): Result {
  const group = g.groups.find((gr) => gr.id === input.groupId);
  if (!group) return { error: `Group "${input.groupId}" does not exist. Read groups from get_canvas.` };
  const role = input.role?.trim().toLowerCase();
  const members = membersOf(g, group).filter(
    (n) =>
      (!role || n.id.toLowerCase().includes(`-${role}`)) &&
      (!input.modelId || n.data.modelId === input.modelId) &&
      // Planning cards and media have nothing these fields change.
      n.type === "model" &&
      !isPlanningModel(n.data.modelId),
  );
  if (members.length === 0) {
    return { error: `No model node in group "${group.id}" matches${role ? ` role "${role}"` : ""}${input.modelId ? ` model "${input.modelId}"` : ""}.` };
  }
  const updates: BatchUpdateNodeItem[] = members.map((n) => ({
    nodeId: n.id,
    ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
    ...(input.aspectRatio !== undefined ? { aspectRatio: input.aspectRatio } : {}),
    ...(input.durationSeconds !== undefined ? { durationSeconds: input.durationSeconds } : {}),
    ...(input.toolParams !== undefined ? { toolParams: input.toolParams } : {}),
  }));
  if (Object.keys(updates[0]!).length === 1) return { error: "Nothing to update." };
  // A Swap / Teleport trim edit also sets the render length to the trimmed section.
  const trim = input.toolParams ? members.find((n) => n.data.modelId === "ffmpeg:trim-speed") : undefined;
  const sync = trim
    ? renderDurationForTrim(g.nodes, group, { ...trim.data.toolParams, ...input.toolParams })
    : undefined;
  if (sync && input.durationSeconds === undefined) {
    const existing = updates.find((u) => u.nodeId === sync.renderId);
    if (existing) existing.durationSeconds = sync.durationSeconds;
    else updates.push({ nodeId: sync.renderId, durationSeconds: sync.durationSeconds });
  }
  return runBatchUpdateNodes(g, handlers, { updates });
}

export function groupNodes(
  g: CanvasAgentWorkingGraph,
  input: { nodeIds: string[]; title?: string; color?: CanvasGroupColor },
): Result {
  const ids = [...new Set(input.nodeIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) return { error: "Pass at least one nodeId." };
  const missing = ids.filter((id) => !g.nodes.some((n) => n.id === id));
  if (missing.length > 0) return { error: `Unknown node id(s): ${missing.join(", ")}.` };
  const group: CanvasGroup = {
    id: `grp-${g.nextId()}`,
    title: input.title?.trim().slice(0, 120) || defaultGroupTitle("custom"),
    color: input.color ?? defaultGroupColor("custom"),
    kind: "custom",
    memberIds: ids,
  };
  g.groups = withGroup(g.groups, group);
  g.ops.push({ kind: "add_group", group });
  return { ok: true, groupId: group.id };
}

export function updateGroup(
  g: CanvasAgentWorkingGraph,
  input: {
    groupId: string;
    title?: string;
    color?: CanvasGroupColor;
    collapsed?: boolean;
    // Full member list. Used when a member was replaced (for example a cheaper frame model).
    memberIds?: string[];
  },
): Result {
  const group = g.groups.find((gr) => gr.id === input.groupId);
  if (!group) return { error: `Group "${input.groupId}" does not exist.` };
  const memberIds = input.memberIds
    ? [...new Set(input.memberIds.map((id) => id.trim()).filter(Boolean))]
    : undefined;
  if (memberIds && memberIds.length === 0) return { error: "A group needs at least one node." };
  const unknown = memberIds?.filter((id) => !g.nodes.some((n) => n.id === id)) ?? [];
  if (unknown.length > 0) return { error: `Unknown node id(s): ${unknown.join(", ")}.` };
  const patch = {
    ...(input.title?.trim() ? { title: input.title.trim().slice(0, 120) } : {}),
    ...(input.color ? { color: input.color } : {}),
    ...(input.collapsed !== undefined ? { collapsed: input.collapsed } : {}),
    ...(memberIds ? { memberIds } : {}),
  };
  if (Object.keys(patch).length === 0) return { error: "Nothing to update." };
  const next = { ...group, ...patch };
  // memberIds can pull a node out of another group, so reuse the same rule as adding a group.
  g.groups = memberIds ? withGroup(g.groups, next) : g.groups.map((gr) => (gr.id === group.id ? next : gr));
  g.ops.push({ kind: "update_group", groupId: group.id, patch });
  return { ok: true, groupId: group.id, ...(memberIds ? { memberIds } : {}) };
}

export function ungroup(g: CanvasAgentWorkingGraph, input: { groupId: string }): Result {
  if (!g.groups.some((gr) => gr.id === input.groupId)) {
    return { error: `Group "${input.groupId}" does not exist.` };
  }
  removeGroup(g, input.groupId);
  return { ok: true, note: "The frame is gone; its nodes stay on the canvas." };
}

export function deleteGroup(g: CanvasAgentWorkingGraph, handlers: Handlers, input: { groupId: string }): Result {
  const group = g.groups.find((gr) => gr.id === input.groupId);
  if (!group) return { error: `Group "${input.groupId}" does not exist.` };
  const ids = membersOf(g, group).map((n) => n.id);
  if (ids.length > 0) {
    const res = runBatchDeleteNodes(g, handlers, { nodeIds: ids });
    if (typeof res.error === "string") return res;
  }
  removeGroup(g, group.id);
  return { ok: true, removedCount: ids.length };
}

// Compact group list for get_canvas and the system prompt.
export function describeGroups(g: CanvasAgentWorkingGraph) {
  return g.groups.map((group) => {
    const characterId = group.params?.characterId;
    return {
      id: group.id,
      title: group.title,
      kind: group.kind,
      color: group.color,
      ...(group.collapsed ? { collapsed: true } : {}),
      memberIds: group.memberIds.slice(0, MAX_GROUP_MEMBERS),
      ...(group.params ? { params: group.params } : {}),
      ...(characterId
        ? { characterName: g.characters.find((c) => c.id === characterId)?.name }
        : {}),
    };
  });
}

const aspectRatio = canvasAspectRatioSchema.describe("Frame shape, e.g. 9:16 for vertical video.");

export const updateGroupNodesSchema = z.object({
  groupId: z.string(),
  role: z
    .string()
    .optional()
    .describe('Only members whose id contains "-<role>", e.g. "voice", "video", "frame", "mux", "grade".'),
  modelId: z.string().optional().describe("Only members running this exact model id."),
  prompt: z.string().max(4000).optional(),
  aspectRatio: aspectRatio.optional(),
  durationSeconds: z.number().optional(),
  toolParams: z.record(z.string(), z.unknown()).optional(),
});

export const groupNodesSchema = z.object({
  nodeIds: z.array(z.string()).min(1).max(MAX_GROUP_MEMBERS),
  title: z.string().max(120).optional(),
  color: canvasGroupColorSchema.optional(),
});

export const updateGroupSchema = z.object({
  groupId: z.string(),
  title: z.string().max(120).optional(),
  color: canvasGroupColorSchema.optional(),
  collapsed: z.boolean().optional(),
  memberIds: z
    .array(z.string())
    .min(1)
    .max(MAX_GROUP_MEMBERS)
    .optional()
    .describe("Replace the member list, keeping this same group. Swap in a node that replaced an old member."),
});

export const groupIdSchema = z.object({ groupId: z.string() });
