// Only lettering changes apply at run time without replanning.
import { z } from "zod";
import type { CanvasNode } from "@/model/canvas";
import { SUBTITLE_LOOK_IDS } from "@/model/subtitle-look-id";
import { directorChangedTargets, isExplainerDirectorNode } from "@/service/canvas/directors/explainer-director";
import { markStaleOutputs } from "@/service/canvas/core/stale-outputs";
import type { CanvasAgentWorkingGraph } from "@/service/canvas-agent/working-graph";
import { DIRECTOR_ERROR } from './director-policy';

export const updateExplainerSettingsSchema = z.strictObject({
  groupId: z.string().optional().describe("Explainer group id; needed only when the canvas has several Explainer Directors."),
  textStyle: z.enum(SUBTITLE_LOOK_IDS).describe("On-screen lettering look. Applies without a replan."),
});

// Legacy callers may still send planning parameters. Reject the entire request.
export type UpdateExplainerSettingsInput = Partial<z.infer<typeof updateExplainerSettingsSchema>> & Record<string, unknown>;

export function pickExplainerDirector(g: CanvasAgentWorkingGraph, groupId?: string): CanvasNode | { error: string } {
  const all = g.nodes.filter(isExplainerDirectorNode);
  if (groupId) {
    const group = g.groups.find((gr) => gr.id === groupId);
    const node = all.find((n) => group?.memberIds.includes(n.id));
    return node ?? { error: `Group "${groupId}" has no Explainer Director. Read groups from get_canvas.` };
  }
  if (all.length === 1) return all[0]!;
  if (all.length === 0) return { error: "No Explainer Director on the canvas. Edit ordinary nodes directly." };
  const names = all.map((n) => g.groups.find((gr) => gr.memberIds.includes(n.id))?.id ?? n.id);
  return { error: `Several Explainer Directors are on the canvas (${names.join(", ")}). Pass groupId.` };
}

export function updateExplainerDirector(g: CanvasAgentWorkingGraph, input: UpdateExplainerSettingsInput): Record<string, unknown> {
  const parsed = updateExplainerSettingsSchema.safeParse(input);
  if (!parsed.success) return { error: DIRECTOR_ERROR };
  const picked = pickExplainerDirector(g, parsed.data.groupId);
  if ("error" in picked) return picked;
  const tp = picked.data.toolParams ?? {};
  if (tp.planStatus === "planning") return { error: "This Explainer is planning right now; wait until it finishes." };
  if (tp.textStyleId === parsed.data.textStyle) return { error: "These are already the Explainer's settings; nothing changes." };
  const patch = { toolParams: { ...tp, textStyleId: parsed.data.textStyle } };
  const after: CanvasNode = { ...picked, data: { ...picked.data, ...patch } };
  g.nodes = g.nodes.map((n) => (n.id === picked.id ? after : n));
  g.ops.push({ kind: "update_node", nodeId: picked.id, patch });
  const stale = markStaleOutputs(g.nodes, g.edges, directorChangedTargets(picked, after, g.edges));
  if (stale.staleIds.length > 0) {
    g.nodes = stale.nodes;
    g.ops.push({ kind: "mark_stale", nodeIds: stale.staleIds });
  }
  return { ok: true, directorId: picked.id, replan: false, note: "The new text style applies when the stills run." };
}
