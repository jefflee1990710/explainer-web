// Arrange connected columns while keeping each group's internal positions intact.
type LayoutNode = {
  id: string;
  position: { x: number; y: number };
  measured?: { width?: number; height?: number };
  width?: number;
  height?: number;
};
type LayoutEdge = { source: string; target: string };

export function autoLayoutCanvas<T extends LayoutNode>(
  nodes: readonly T[],
  edges: readonly LayoutEdge[],
  groups: readonly { id: string; memberIds: readonly string[] }[],
): T[] {
  const membership = new Map(groups.flatMap(group => group.memberIds.map(id => [id, `group:${group.id}`] as const)));
  const units = new Map<string, T[]>();
  for (const node of nodes) {
    const key = membership.get(node.id) ?? `node:${node.id}`;
    const members = units.get(key) ?? [];
    members.push(node);
    units.set(key, members);
  }
  const owner = new Map([...units].flatMap(([key, members]) => members.map(node => [node.id, key] as const)));
  const outgoing = new Map([...units.keys()].map(key => [key, new Set<string>()]));
  const indegree = new Map([...units.keys()].map(key => [key, 0]));
  const ranks = new Map([...units.keys()].map(key => [key, 0]));
  for (const edge of edges) {
    const source = owner.get(edge.source), target = owner.get(edge.target);
    if (!source || !target || source === target || outgoing.get(source)!.has(target)) continue;
    outgoing.get(source)!.add(target);
    indegree.set(target, indegree.get(target)! + 1);
  }
  const pending = new Set(units.keys());
  // Break cycles deterministically so every node can still be placed.
  while (pending.size) {
    const key = [...pending].find(id => indegree.get(id) === 0) ?? pending.values().next().value!;
    pending.delete(key);
    for (const target of outgoing.get(key)!) {
      if (!pending.has(target)) continue;
      ranks.set(target, Math.max(ranks.get(target)!, ranks.get(key)! + 1));
      indegree.set(target, indegree.get(target)! - 1);
    }
  }
  const boxes = new Map([...units].map(([key, members]) => {
    const x = Math.min(...members.map(node => node.position.x));
    const y = Math.min(...members.map(node => node.position.y));
    const width = Math.max(...members.map(node => node.position.x + (node.measured?.width ?? node.width ?? 320))) - x;
    const height = Math.max(...members.map(node => node.position.y + (node.measured?.height ?? node.height ?? 300))) - y;
    return [key, { x, y, width, height }] as const;
  }));
  const positions = new Map<string, { x: number; y: number }>();
  let x = 0;
  for (const rank of [...new Set(ranks.values())].sort((a, b) => a - b)) {
    const column = [...units.keys()].filter(key => ranks.get(key) === rank);
    let y = 0;
    for (const key of column) {
      positions.set(key, { x, y });
      y += boxes.get(key)!.height + 100;
    }
    x += Math.max(...column.map(key => boxes.get(key)!.width)) + 160;
  }
  return nodes.map(node => {
    const key = owner.get(node.id)!;
    const box = boxes.get(key)!, position = positions.get(key)!;
    return { ...node, position: { x: position.x + node.position.x - box.x, y: position.y + node.position.y - box.y } };
  });
}
