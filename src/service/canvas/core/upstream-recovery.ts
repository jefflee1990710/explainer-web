import { UPSTREAM_FAILED_ERROR } from "./orphan-busy";

type NodeState = { id: string; data: { status?: string; lastError?: string } };
type Link = { source: string; target: string };

// Follow only inherited failures; never hide an error from a node's own job.
export function recoveringDependencyIds(nodes: readonly NodeState[], edges: readonly Link[]): Set<string> {
  const blocked = new Set(nodes.filter(n => n.data.status === "failed" && n.data.lastError === UPSTREAM_FAILED_ERROR).map(n => n.id));
  const children = new Map<string, string[]>();
  for (const edge of edges) {
    if (!blocked.has(edge.target)) continue;
    const list = children.get(edge.source) ?? [];
    list.push(edge.target);
    children.set(edge.source, list);
  }
  const queue = nodes.filter(n => n.data.status === "queued" || n.data.status === "running").map(n => n.id);
  const recovering = new Set<string>();
  for (let i = 0; i < queue.length; i++) {
    for (const id of children.get(queue[i]!) ?? []) {
      if (recovering.has(id)) continue;
      recovering.add(id);
      queue.push(id);
    }
  }
  return recovering;
}
