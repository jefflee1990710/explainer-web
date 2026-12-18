"use client";

import { useCallback } from "react";
import type { CanvasAgentGraph } from "@/model/canvas-agent";
import type { SendCanvasAgentMessageInput, SendCanvasAgentMessageResult } from "@/presentation/actions/canvas-agent";
import {
  streamCanvasAgentMessageAction,
  confirmCanvasAgentExecutionAction,
  undoCanvasAgentTurnAction,
} from "@/presentation/actions/canvas-agent";
import { isPlanDirectorNode } from "@/service/canvas/directors/explainer-director";
import {
  isExplainerPlannerNode,
  readPlannerParams,
} from "@/service/canvas/directors/explainer-planner";
import type { CanvasModelSpec } from "@/service/canvas/catalog/model-catalog";
import { toFlowNodes, toFlowEdges, type FlowNode } from "./canvas-graph-state";
import type { Edge } from "@xyflow/react";

type Deps = {
  canvasId: string;
  models: readonly CanvasModelSpec[];
  withAgentSave: <T>(
    task: (base: CanvasAgentGraph) => Promise<T>,
  ) => Promise<T>;
  acceptGraph: (
    base: CanvasAgentGraph,
    remote: CanvasAgentGraph,
  ) => number | null;
  readGraph: () => CanvasAgentGraph;
  requestLayout: (request: { messageId: string; nodeIds?: string[] } | null) => void;
  startDirectorPlan: (
    id: string,
    graph: { nodes: FlowNode[]; edges: Edge[] },
  ) => Promise<void>;
};
export function useCanvasAgentReplay({
  canvasId,
  models,
  withAgentSave,
  acceptGraph,
  readGraph,
  startDirectorPlan,
  requestLayout,
}: Deps) {
  const sendAgentTurn = useCallback(
    async (input: SendCanvasAgentMessageInput, onText?: (text: string) => void, onProgress?: (label: string) => void) => {
      const result = await withAgentSave(async (base) => {
        const stream = await streamCanvasAgentMessageAction(input);
        const reader = stream.getReader();
        let res: SendCanvasAgentMessageResult | undefined;
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value.type === 'text') onText?.(value.text);
            else if (value.type === 'progress') onProgress?.(value.label);
            else res = value.result;
          }
        } finally {
          reader.releaseLock();
        }
        if (!res) throw new Error('Assistant stream ended without a result');
        if (!res.ok) return res;
        if (input.askOnly) return { ...res, active: false };
        // Apply the persisted result, including remote edits, normalized groups and skipped writes.
        const conflicts = acceptGraph(base, res.graph);
        return {
          ...res,
          conflicts: res.conflicts + (conflicts ?? 0),
          active: conflicts !== null,
        };
      });
      if (result.ok && result.active) {
        // Approved plans also get a receipt, even when appliedNodeIds is empty.
        if (result.undoId === result.reply.id && result.graph.nodes.length) {
          requestLayout({ messageId: result.reply.id, nodeIds: result.fitViewNodeIds });
        }
        const graph = readGraph();
        const touched = new Set(result.appliedNodeIds);
        const added = new Set(
          result.ops.flatMap((op) =>
            op.kind === "add_node" ? [op.node.id] : [],
          ),
        );
        for (const n of graph.nodes) {
          if (!touched.has(n.id)) continue;
          if (
            (added.has(n.id) &&
              isExplainerPlannerNode(n) &&
              !readPlannerParams(n).plannerVideoId) ||
            (added.has(n.id) && isPlanDirectorNode(n) &&
              n.data.toolParams?.replanRequested === true)
          ) {
            const latest = readGraph();
            await startDirectorPlan(n.id, {
              nodes: toFlowNodes(latest.nodes),
              edges: toFlowEdges(latest.edges, latest.nodes, models),
            });
          }
        }
      }
      return result;
    },
    [withAgentSave, acceptGraph, readGraph, startDirectorPlan, models, requestLayout],
  );
  const undoAgentTurn = useCallback(
    (messageId: string, threadId?: string) =>
      withAgentSave(async (base) => {
        const res = await undoCanvasAgentTurnAction(canvasId, messageId, threadId);
        if (!res.ok) return false;
        requestLayout(null);
        acceptGraph(base, res.graph);
        return true;
      }),
    [canvasId, withAgentSave, acceptGraph, requestLayout],
  );
  const confirmAgentExecution = useCallback((messageId:string,quoteId:string,threadId?:string) =>
    withAgentSave(async () => confirmCanvasAgentExecutionAction(canvasId,messageId,quoteId,threadId)), [canvasId,withAgentSave]);
  return { sendAgentTurn, undoAgentTurn, confirmAgentExecution };
}
