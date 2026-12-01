import type { CanvasAgentGraph, CanvasGraphDelta } from "@/model/canvas-agent";

type Change<T> = { id: string; before?: T; after?: T };
const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => equal(v, b[i]));
  if (!record(a) || !record(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) =>
    equal(a[k], b[k]),
  );
}
function diff<T extends { id: string }>(before: T[], after: T[]): Change<T>[] {
  const a = new Map(before.map((x) => [x.id, x])),
    b = new Map(after.map((x) => [x.id, x]));
  return [...new Set([...a.keys(), ...b.keys()])]
    .filter((id) => !equal(a.get(id), b.get(id)))
    .map((id) => ({
      id,
      ...(a.has(id) ? { before: a.get(id) } : {}),
      ...(b.has(id) ? { after: b.get(id) } : {}),
    }));
}
export function graphDelta(
  before: CanvasAgentGraph,
  after: CanvasAgentGraph,
): CanvasGraphDelta {
  const a = before.edges.map((e) => e.id),
    b = after.edges.map((e) => e.id);
  // Even removals need their original order when undo restores a multi-input wire.
  return {
    nodes: diff(before.nodes, after.nodes),
    edges: diff(before.edges, after.edges),
    groups: diff(before.groups ?? [], after.groups ?? []),
    ...(!equal(a, b) ? { edgeOrder: { before: a, after: b } } : {}),
  };
}
function reverse<T>(changes: Change<T>[]): Change<T>[] {
  return changes.map(({ id, before, after }) => ({
    id,
    before: after,
    after: before,
  }));
}
export function reverseDelta(delta: CanvasGraphDelta): CanvasGraphDelta {
  return {
    nodes: reverse(delta.nodes),
    edges: reverse(delta.edges),
    groups: reverse(delta.groups),
    ...(delta.edgeOrder
      ? {
          edgeOrder: {
            before: delta.edgeOrder.after,
            after: delta.edgeOrder.before,
          },
        }
      : {}),
  };
}
// Merge only fields still matching their preimage. Arrays are indivisible (order is meaningful).
export function reconcileGraph(
  live: CanvasAgentGraph,
  delta: CanvasGraphDelta,
  options: { preferIncoming?: boolean } = {},
) {
  let conflicts = 0;
  function merge(current: unknown, before: unknown, after: unknown): unknown {
    if (equal(before, after) || equal(current, after)) return current;
    if (equal(current, before)) return after;
    if (record(current) && record(before) && record(after)) {
      const next = { ...current };
      for (const key of new Set([
        ...Object.keys(before),
        ...Object.keys(after),
      ])) {
        if (key === "__proto__" || key === "constructor" || key === "prototype")
          continue;
        const value = merge(current[key], before[key], after[key]);
        if (value === undefined) delete next[key];
        else next[key] = value;
      }
      return next;
    }
    conflicts++;
    return options.preferIncoming ? after : current;
  }
  function apply<T extends { id: string }>(
    items: T[],
    changes: Change<T>[],
  ): T[] {
    const result = new Map(items.map((x) => [x.id, x]));
    for (const c of changes) {
      const value = merge(result.get(c.id), c.before, c.after) as T | undefined;
      if (value) result.set(c.id, value);
      else result.delete(c.id);
    }
    return [...result.values()];
  }
  let edges = apply(live.edges, delta.edges);
  // Two editors may have rewired the same input using different edge IDs. Keep the
  // live wire when restoring or adding another would duplicate the connection.
  const originalIds = new Set(live.edges.map((edge) => edge.id));
  const connectionKey = (e: CanvasAgentGraph["edges"][number]) =>
    JSON.stringify([e.source, e.sourceHandle, e.target, e.targetHandle]);
  const connections = new Set(
    edges.filter((e) => originalIds.has(e.id)).map(connectionKey),
  );
  edges = edges.filter((edge) => {
    if (originalIds.has(edge.id)) return true;
    const key = connectionKey(edge);
    if (connections.has(key)) {
      conflicts++;
      return false;
    }
    connections.add(key);
    return true;
  });
  const groups = apply(live.groups ?? [], delta.groups);
  const nodes = apply(
    live.nodes,
    delta.nodes.filter((c) => {
      if (c.after || !live.nodes.some((n) => n.id === c.id)) return true;
      // Never cascade a deletion through another editor's newly added wire or group membership.
      if (
        edges.some((e) => e.source === c.id || e.target === c.id) ||
        groups.some((g) => g.memberIds.includes(c.id))
      ) {
        conflicts++;
        return false;
      }
      return true;
    }),
  );
  const ids = new Set(nodes.map((n) => n.id));
  edges = edges.filter((e) => {
    if (ids.has(e.source) && ids.has(e.target)) return true;
    conflicts++;
    return false;
  });
  if (delta.edgeOrder) {
    const { before, after } = delta.edgeOrder;
    const currentIds = live.edges.map((e) => e.id);
    const previous = new Set(before),
      next = new Set(after),
      present = new Set(currentIds);
    const currentOrder = currentIds.filter((id) => previous.has(id));
    if (
      equal(
        currentOrder,
        before.filter((id) => present.has(id)),
      )
    ) {
      // Keep unrelated wires in their slots when a later edit added another one.
      const byId = new Map(edges.map((e) => [e.id, e]));
      const ordered = after.flatMap((id) => byId.get(id) ?? []);
      let index = 0;
      edges = edges.map((e) => (next.has(e.id) ? ordered[index++] : e));
    } else if (
      !equal(
        currentIds.filter((id) => next.has(id)),
        after.filter((id) => present.has(id)),
      )
    )
      conflicts++;
  }
  return {
    graph: {
      nodes,
      edges,
      groups: groups
        .map((g) => ({
          ...g,
          memberIds: g.memberIds.filter((id) => {
            if (ids.has(id)) return true;
            conflicts++;
            return false;
          }),
        }))
        .filter((g) => g.memberIds.length),
    },
    conflicts,
  };
}
