// Life and Poster land as visible wired groups. No planning cards are created.
import type { CanvasGroup } from "@/model/canvas";
import { defaultGroupColor, defaultGroupTitle, withGroup } from "@/service/canvas/core/groups";
import { AVAILABLE_SCRO_GROUP_TOOLS, buildAgentScroGroup, type ScroGroupToolInput } from "@/service/canvas-agent/scro-group-tool";
import { DIRECTOR_ERROR, hasDirectorIntent } from './director-policy';
import {
  CANVAS_AGENT_MAX_ADDED_NODES,
  type CanvasAgentToolResult,
  type CanvasAgentWorkingGraph,
} from "@/service/canvas-agent/working-graph";

export function addScroGroup(g: CanvasAgentWorkingGraph, input: ScroGroupToolInput): CanvasAgentToolResult {
  if (!AVAILABLE_SCRO_GROUP_TOOLS.some((tool) => tool === input.tool)) {
    return { error: `Tool "${input.tool}" is not available for new assistant groups.` };
  }
  const aspect = input.aspectRatio ?? "9:16";
  const built = buildAgentScroGroup(g, input, aspect, input.prompt?.trim() ?? "");
  if ("error" in built) return { error: built.error };
  const group = built.group;
  if (group.nodes.some(node => hasDirectorIntent(node.data))) return { error: DIRECTOR_ERROR };
  if (g.addedNodes + group.nodes.length > CANVAS_AGENT_MAX_ADDED_NODES) {
    return {
      error: `This group adds ${group.nodes.length} nodes, over the limit of ${CANVAS_AGENT_MAX_ADDED_NODES} new nodes per message.`,
    };
  }
  for (const node of group.nodes) {
    g.nodes.push(node);
    g.ops.push({ kind: "add_node", node });
  }
  g.addedNodes += group.nodes.length;
  for (const edge of group.edges) {
    g.edges.push(edge);
    g.ops.push({ kind: "add_edge", edge });
  }
  const frame: CanvasGroup = {
    id: group.groupId,
    title: defaultGroupTitle(input.tool),
    color: defaultGroupColor(input.tool),
    kind: input.tool,
    memberIds: group.nodes.map((n) => n.id),
    params: { aspectRatio: aspect, ...(input.characterId ? { characterId: input.characterId } : {}) },
  };
  g.groups = withGroup(g.groups, frame);
  g.ops.push({ kind: "add_group", group: frame });
  return {
    ok: true,
    groupId: frame.id,
    nodeIds: group.nodes.map((n) => n.id),
    outputNodeId: group.outputNodeId,
  };
}
