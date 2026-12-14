// Edit stored clip text directly so assistant changes never invoke the director LLM.
import { z } from "zod";
import { directorChangedTargets, isPlanDirectorNode, readDirectorPlan } from "@/service/canvas/directors/explainer-director";
import { markStaleOutputs } from "@/service/canvas/core/stale-outputs";
import type { CanvasAgentWorkingGraph } from "./working-graph";

export const updateDirectorClipsSchema = z.object({
  nodeId: z.string(),
  clips: z.array(z.object({
    clipNumber: z.number().int().positive(),
    framePrompt: z.string().optional(),
    videoPrompt: z.string().optional(),
    spokenLine: z.string().optional(),
  })).min(1).max(120),
});

export function updateDirectorClips(g: CanvasAgentWorkingGraph, input: z.infer<typeof updateDirectorClipsSchema>): Record<string, unknown> {
  const node = g.nodes.find(n => n.id === input.nodeId);
  if (!node || !isPlanDirectorNode(node)) return { error: "Choose an existing Explainer or Talking Head card from get_canvas." };
  if (node.data.toolParams?.planStatus === "planning") return { error: "Wait until the current planning finishes before editing its clips." };
  const plan = readDirectorPlan(node);
  if (!plan) return { error: "This card has no planned clips. Build ordinary prompt, image, video and voice nodes directly, or ask the user to press Plan on the card." };
  const seen = new Set<number>();
  for (const edit of input.clips) {
    if (!plan.clips.some(c => c.clipNumber === edit.clipNumber) || seen.has(edit.clipNumber)) return { error: `Unknown or duplicate clip ${edit.clipNumber}. Read get_node_detail first.` };
    if (edit.framePrompt === undefined && edit.videoPrompt === undefined && edit.spokenLine === undefined) return { error: `Clip ${edit.clipNumber} has no text changes.` };
    // Talking Head uses a single opening still; later clips have no frame handle.
    if (edit.framePrompt !== undefined && Boolean(edit.framePrompt.trim()) !== Boolean(plan.clips.find(c => c.clipNumber === edit.clipNumber)!.framePrompt.trim())) return { error: "Keep existing frame outputs; edit their text without adding or removing frame handles." };
    seen.add(edit.clipNumber);
  }
  const edits = new Map(input.clips.map(c => [c.clipNumber, c]));
  const clips = plan.clips.map(c => {
    const edit = edits.get(c.clipNumber);
    return edit ? { ...c, ...Object.fromEntries(Object.entries(edit).filter(([, value]) => value !== undefined)) } : c;
  });
  const patch = { toolParams: { ...node.data.toolParams, plan: { ...plan, clips } } };
  const after = { ...node, data: { ...node.data, ...patch } };
  const targets = directorChangedTargets(node, after, g.edges);
  const affected = new Set(targets);
  for (let size = -1; size !== affected.size;) {
    size = affected.size;
    for (const edge of g.edges) if (affected.has(edge.source)) affected.add(edge.target);
  }
  if (g.nodes.some(n => affected.has(n.id) && (n.data.status === "queued" || n.data.status === "running"))) return { error: "Affected nodes are generating; wait until they finish before editing." };
  g.nodes = g.nodes.map(n => n.id === node.id ? after : n);
  g.ops.push({ kind: "update_node", nodeId: node.id, patch });
  const stale = markStaleOutputs(g.nodes, g.edges, targets);
  g.nodes = stale.nodes;
  if (stale.staleIds.length) g.ops.push({ kind: "mark_stale", nodeIds: stale.staleIds });
  return { ok: true, nodeId: node.id, note: "Clip text updated directly. No director planning was started. Ask the user to run affected nodes to regenerate media." };
}
