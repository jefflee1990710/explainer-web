// Pure planning only: reuse good previews and never submit jobs or replan directors.
import type { CanvasEdge, CanvasNode } from "@/model/canvas";
import { isOutputStale, outdatedNodeReasons } from "@/service/canvas/core/stale-outputs";
import { directorNeedsReplan, directorNodeWithWiredPrompt, isPlanDirectorNode } from "@/service/canvas/directors/explainer-director";
import { readConnectedPromptText } from "@/service/canvas/core/graph/inputs";
import { isExplainerPlannerNode } from "@/service/canvas/directors/explainer-planner";
import { isScroDirectorNode } from "@/service/canvas/directors/scro-director";

export type AffectedRunPlan = {
  // Runnable model nodes; blocked dependencies and reusable ancestors are excluded.
  nodeIds: string[];
  // Selected nodes with an existing preview that the flow must not skip.
  rerunNodeIds: string[];
  // Blocking busy/director cards and the affected model nodes waiting on them.
  blockedNodeIds: string[];
};

export function planAffectedRun(
  nodes: readonly CanvasNode[],
  edges: readonly CanvasEdge[],
): AffectedRunPlan {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const order = new Map(nodes.map((node, index) => [node.id, index]));
  const children = new Map(nodes.map((node) => [node.id, new Set<string>()]));
  const parents = new Map(nodes.map((node) => [node.id, new Set<string>()]));
  for (const edge of edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target)) continue;
    children.get(edge.source)!.add(edge.target);
    parents.get(edge.target)!.add(edge.source);
  }

  // Validate the entire graph, including passive paths and unrelated completed branches.
  const degrees = new Map(nodes.map((node) => [node.id, parents.get(node.id)!.size]));
  const sort = (ids: string[]) => ids.sort((a, b) => order.get(a)! - order.get(b)!);
  let wave = nodes.filter((node) => degrees.get(node.id) === 0).map((node) => node.id);
  const waveOrder: string[] = [];
  while (wave.length > 0) {
    waveOrder.push(...wave);
    const next: string[] = [];
    for (const id of wave) {
      for (const child of children.get(id)!) {
        const degree = degrees.get(child)! - 1;
        degrees.set(child, degree);
        if (degree === 0) next.push(child);
      }
    }
    wave = sort(next);
  }
  if (waveOrder.length !== nodes.length) {
    throw new Error("Cannot compute execution waves: cycle detected in canvas graph");
  }

  const isBusy = (node: CanvasNode) => node.data.status === "queued" || node.data.status === "running";
  // Match computeExecutionWaves: planner and Scro director cards never generate here.
  const isRunnable = (node: CanvasNode) =>
    node.type === "model" && !isExplainerPlannerNode(node) && !isScroDirectorNode(node);
  // Use the same effective topic as the director card; promptEdited stops following wires.
  const effectiveNodes = nodes.map((node) => isPlanDirectorNode(node)
    ? directorNodeWithWiredPrompt(node, readConnectedPromptText(node.id, nodes, edges))
    : node);
  const replanDirectorIds = new Set(effectiveNodes
    .filter((node) => isPlanDirectorNode(node) && directorNeedsReplan(node))
    .map((node) => node.id));
  const reasons = outdatedNodeReasons(effectiveNodes, edges);
  const isStale = (node: CanvasNode) => reasons.get(node.id) === "inputs" || isOutputStale(node.data);
  const isReusable = (node: CanvasNode) =>
    node.data.status === "completed" && Boolean(node.data.outputUrl?.trim()) && !isStale(node);
  const affected = new Set<string>();
  const pending: string[] = [];
  const includeDescendants = (id: string) => {
    const queue = [id];
    for (let index = 0; index < queue.length; index++) {
      const current = queue[index];
      if (affected.has(current)) continue;
      affected.add(current);
      pending.push(current);
      queue.push(...children.get(current)!);
    }
  };

  // Replan-required settings affect all descendants even before previews receive stale stamps.
  for (const id of replanDirectorIds) {
    for (const child of children.get(id)!) includeDescendants(child);
  }
  for (const node of nodes) {
    if (isBusy(node) || isExplainerPlannerNode(node) || isScroDirectorNode(node)) continue;
    if (isStale(node) || (isRunnable(node) && !isReusable(node))) includeDescendants(node.id);
  }

  const blockers = new Set<string>();
  const visitedAncestors = new Set<string>();
  const requireAncestor = (id: string) => {
    if (visitedAncestors.has(id)) return;
    visitedAncestors.add(id);
    const node = byId.get(id)!;
    if (isBusy(node)) {
      blockers.add(id);
      return;
    }
    if (replanDirectorIds.has(id)) {
      blockers.add(id);
      return;
    }
    // A cached output ends this dependency path; its own parents need no work.
    if (isRunnable(node)) {
      if (!affected.has(id) && isReusable(node)) return;
      if (!affected.has(id)) includeDescendants(id);
    }
    for (const parent of parents.get(id)!) requireAncestor(parent);
  };
  for (let index = 0; index < pending.length; index++) {
    const id = pending[index];
    const node = byId.get(id)!;
    if (isRunnable(node)) requireAncestor(id);
  }

  // Blocking propagates only through needed work; a reused completed output is a boundary.
  const blocked = new Set(blockers);
  const queue = [...blockers];
  for (let index = 0; index < queue.length; index++) {
    for (const child of children.get(queue[index])!) {
      if (blocked.has(child)) continue;
      if (isRunnable(byId.get(child)!) && !affected.has(child)) continue;
      blocked.add(child);
      queue.push(child);
    }
  }
  const nodeIds = waveOrder.filter((id) => affected.has(id) && isRunnable(byId.get(id)!) && !blocked.has(id));
  return {
    nodeIds,
    rerunNodeIds: nodeIds.filter((id) => Boolean(byId.get(id)!.data.outputUrl?.trim())),
    blockedNodeIds: waveOrder.filter((id) => blockers.has(id) || (affected.has(id) && isRunnable(byId.get(id)!) && blocked.has(id))),
  };
}
