import { assertLockedOutputs } from '@/service/canvas/review';
import { recordCanvasRevision, withCanvasHistoryTransaction } from '@/dao/canvas-revisions';
import { authorizeResourceEdits } from '@/service/canvas/sharing/resources';
import { ownsCanvasResource } from '@/service/canvas/sharing/resource-records';
import { canvasMemberFilter } from '@/service/canvas/sharing/access';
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
import type { CanvasAgentGraph, CanvasAgentUndo, CanvasGraphDelta } from "@/model/canvas-agent";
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
    ...canvasMemberFilter(userId),
  });
}
type Edit =
  | { delta: CanvasGraphDelta; scdlBase?: string; turnId?: string; threadId?: string; viewport?: CanvasViewport; layoutFor?: string }
  | { undoId: string; threadId?: string };
// Compare the graph itself: some workers update metadata without changing updatedAt.
export async function commitGraphEdit(
  userId: string,
  id: string,
  edit: Edit,
  session?: ClientSession,
  deps = { projects: canvasProjectsCollection },
): Promise<{ project: import('@/model/canvas').CanvasProject; conflicts: number; applied: boolean } | null> {
  if (!ObjectId.isValid(id)) return null;
  if (!session && deps.projects === canvasProjectsCollection) {
    return withCanvasHistoryTransaction(s => commitGraphEdit(userId, id, edit, s, deps));
  }
  const col = await deps.projects();
  // Membership remains in every CAS predicate so revocation wins a stale read.
  const owner = { _id: new ObjectId(id), ...canvasMemberFilter(userId) };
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
      if (doc.agentUndo?.messageId !== edit.undoId || doc.agentUndo.threadId !== edit.threadId ||
          (doc.agentUndo.userId ?? doc.clerkUserId) !== userId) return null;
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
    if (doc.editorUserIds?.length || doc.clerkUserId !== userId) {
      // Execution receipts belong to the server, not to an editable shared snapshot.
      const previous = new Map(doc.nodes.map((node) => [node.id, node]));
      parsed.nodes = parsed.nodes.map((node) => {
        const saved = previous.get(node.id);
        const data = { ...node.data };
        const keys = ['status', 'lastJobId', 'lastCostUsd', 'lastError', 'outputClearedAt', 'klingDraft'] as const;
        for (const key of keys) delete data[key];
        if (saved) for (const key of keys) {
          if (saved.data[key] != null) Object.assign(data, { [key]: saved.data[key] });
        }
        if (saved && (saved.data.status === 'running' || saved.data.status === 'queued')) {
          return { ...saved, position: node.position };
        }
        return { ...node, data };
      });
      // A running node cannot be deleted/recreated to evade its job association.
      for (const node of doc.nodes) {
        if ((node.data.status === 'running' || node.data.status === 'queued') && !parsed.nodes.some((item) => item.id === node.id)) parsed.nodes.push(node);
      }
    }
    assertLockedOutputs(doc,parsed.nodes);
    const resourceGrants = await authorizeResourceEdits(doc.nodes, parsed.nodes, doc.resourceGrants ?? [], userId, ownsCanvasResource);
    const actual = graphDelta(before, parsed);
    const changed =
      actual.nodes.length +
      actual.edges.length +
      actual.groups.length +
      Number(Boolean(actual.edgeOrder));
    // Measured positions arrive after the turn. Undo must include them, but not concurrent edits.
    let agentUndo: CanvasAgentUndo | undefined = "turnId" in edit && edit.turnId && changed
      ? { messageId: edit.turnId, ...(edit.threadId ? { threadId: edit.threadId } : {}), delta: actual, userId }
      : undefined;
    const receipt = doc.agentUndo;
    if ("layoutFor" in edit && receipt && edit.layoutFor === receipt.messageId && receipt.userId === userId && !conflicts) {
      const prior = reconcileGraph(before, reverseDelta(receipt.delta));
      if (!prior.conflicts) {
        const positions = new Map(parsed.nodes.map(n => [n.id, n.position]));
        const nodes = before.nodes.map(n => ({ ...n, position: positions.get(n.id) ?? n.position }));
        agentUndo = { ...receipt, delta: graphDelta(prior.graph, { ...before, nodes }) };
      }
    }
    const result = await col.findOneAndUpdate(
      {
        ...owner,
        editorUserIds: doc.editorUserIds ?? { $exists: false },
        updatedAt: doc.updatedAt,
        nodes: doc.nodes,
        edges: doc.edges,
        groups: doc.groups ?? { $exists: false },
        "agentUndo.messageId": doc.agentUndo?.messageId ?? { $exists: false },
      },
      {
        $set: {
          ...parsed,
          resourceGrants,
          updatedAt: new Date(
            Math.max(Date.now(), doc.updatedAt.getTime() + 1),
          ),
          ...("viewport" in edit && edit.viewport && !doc.editorUserIds?.length && doc.clerkUserId === userId
            ? { viewport: canvasViewportSchema.parse(edit.viewport) }
            : {}),
          ...(agentUndo ? { agentUndo } : {}),
        },
        ...("undoId" in edit ? { $unset: { agentUndo: "" as const } } : {}),
      },
      { returnDocument: "after", session },
    );
    if (result) {
      if (session) await recordCanvasRevision(doc, result, userId, agentUndo || 'undoId' in edit ? 'assistant' : 'manual', session);
      return { project: result, conflicts, applied: true };
    }
  }
  throw new Error("Canvas changed repeatedly. Please retry.");
}
