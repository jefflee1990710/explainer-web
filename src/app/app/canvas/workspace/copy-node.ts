import type { CanvasNode } from "@/model/canvas";

// Copies are independent of the source job and its connected graph.
export function copyCanvasNode(node: CanvasNode, id: string): CanvasNode {
  const data = structuredClone(node.data);
  delete data.lastJobId;
  delete data.motionArtwork;
  delete data.lastError;
  delete data.lastCostUsd;
  if (data.toolParams?.planStatus === "planning") {
    delete data.toolParams.planStatus;
    delete data.toolParams.planError;
  }
  if (data.status === "running" || data.status === "queued" || data.status === "failed") {
    data.status = data.outputUrl || data.text ? "completed" : "idle";
  }
  return { id, type: node.type, position: { x: node.position.x + 48, y: node.position.y + 48 }, data };
}
