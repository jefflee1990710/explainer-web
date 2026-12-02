import { encodeScdl } from '@/service/canvas/core/scdl/codec';
import { validateScdlGraph } from '@/service/canvas/core/scdl/validate';
import { getCanvasModelCatalog } from '@/service/canvas/catalog/model-catalog';
import { ObjectId, type ClientSession } from "mongodb";
import { z } from "zod";
import { canvasProjectsCollection } from "@/dao";
import {
  canvasNodeSchema,
  canvasEdgeSchema,
  canvasGroupSchema,
  canvasViewportSchema,
  type CanvasViewport,
} from "@/model/canvas";
import type { CanvasAgentGraph, CanvasGraphDelta } from "@/model/canvas-agent";
import { canvasGroupsForProject } from "@/service/canvas/core/groups";
import { mergeCanvasNodeSnapshots } from "@/service/canvas/core/graph";
import {
  graphDelta,
  reconcileGraph,
  reverseDelta,
} from "@/service/canvas-agent/reconcile";

export const editorGraphSchema = z.object({
  nodes: z.array(canvasNodeSchema),
  edges: z.array(canvasEdgeSchema),
  groups: z.array(canvasGroupSchema).max(200).optional(),
});
export async function readOwnedCanvas(userId: string, id: string) {
  if (!ObjectId.isValid(id)) return null;
  return (await canvasProjectsCollection()).findOne({
    _id: new ObjectId(id),
    clerkUserId: userId,
  });
}
type Edit =
  | { delta: CanvasGraphDelta; scdlBase?: string; turnId?: string; viewport?: CanvasViewport }
  | { undoId: string };
// Compare the graph itself: some workers update metadata without changing updatedAt.
export async function commitGraphEdit(
  userId: string,
  id: string,
  edit: Edit,
  session?: ClientSession,
  deps = { projects: canvasProjectsCollection },
) {
  if (!ObjectId.isValid(id)) return null;
  const col = await deps.projects();
  const owner = { _id: new ObjectId(id), clerkUserId: userId };
  for (let i = 0; i < 5; i++) {
    const doc = await col.findOne(owner, { session });
    if (!doc) return null;
    const before: CanvasAgentGraph = {
      nodes: doc.nodes,
      edges: doc.edges,
      groups: canvasGroupsForProject(doc.nodes, doc.groups),
    };
    let change: CanvasGraphDelta;
    if ("undoId" in edit) {
      if (doc.agentUndo?.messageId !== edit.undoId) return null;
      change = reverseDelta(doc.agentUndo.delta);
    } else change = edit.delta;
    const { graph, conflicts } = reconcileGraph(before, change);
    // Undo is all-or-nothing: retain its receipt if a later edit prevents a safe reversal.
    if ("undoId" in edit && conflicts)
      return { project: doc, conflicts, applied: false };
    // XML replacement is atomic: never merge a stale tab's text into a different graph.
    if ('scdlBase' in edit && edit.scdlBase !== undefined) {
      if (encodeScdl(before) !== edit.scdlBase || conflicts) return {project:doc,conflicts:Math.max(1,conflicts),applied:false};
      validateScdlGraph(graph, await getCanvasModelCatalog(), before);
    }
    const parsed = editorGraphSchema.parse(graph);
    parsed.nodes = mergeCanvasNodeSnapshots(doc.nodes, parsed.nodes);
    const actual = graphDelta(before, parsed);
    const changed =
      actual.nodes.length +
      actual.edges.length +
      actual.groups.length +
      Number(Boolean(actual.edgeOrder));
    const result = await col.findOneAndUpdate(
      {
        ...owner,
        updatedAt: doc.updatedAt,
        nodes: doc.nodes,
        edges: doc.edges,
        groups: doc.groups ?? { $exists: false },
        "agentUndo.messageId": doc.agentUndo?.messageId ?? { $exists: false },
      },
      {
        $set: {
          ...parsed,
          updatedAt: new Date(
            Math.max(Date.now(), doc.updatedAt.getTime() + 1),
          ),
          ...("viewport" in edit && edit.viewport
            ? { viewport: canvasViewportSchema.parse(edit.viewport) }
            : {}),
          ...("turnId" in edit && edit.turnId && changed
            ? { agentUndo: { messageId: edit.turnId, delta: actual } }
            : {}),
        },
        ...("undoId" in edit ? { $unset: { agentUndo: "" as const } } : {}),
      },
      { returnDocument: "after", session },
    );
    if (result) return { project: result, conflicts, applied: true };
  }
  throw new Error("Canvas changed repeatedly. Please retry.");
}
