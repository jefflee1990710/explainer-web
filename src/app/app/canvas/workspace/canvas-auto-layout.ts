import { groupFrameBounds } from "@/service/canvas/core/groups";
import { canvasNodeRect, COLLAPSED_FRAME_SIZE } from "../groups/group-frames";

// Arrange connected columns using the visible bounds of nodes and group frames.
type LayoutNode = {
  id: string;
  position: { x: number; y: number };
  measured?: { width?: number; height?: number };
  width?: number;
  height?: number;
};
type LayoutEdge = { source: string; target: string };

// Collapsed members are never measured by React Flow.
export function readyForAgentLayout(nodes: readonly { hidden?: boolean; dragging?: boolean; measured?: LayoutNode['measured'] }[]) {
  return nodes.every(n => n.hidden || (!n.dragging && n.measured?.width && n.measured.height));
}

export function autoLayoutCanvas<T extends LayoutNode>(
  nodes: readonly T[],
  edges: readonly LayoutEdge[],
  groups: readonly { id: string; memberIds: readonly string[]; collapsed?: boolean }[],
): T[] {
  const membership = new Map(groups.flatMap(group => group.memberIds.map(id => [id, `group:${group.id}`] as const)));
  const units = new Map<string, T[]>();
  for (const node of nodes) {
    const key = membership.get(node.id) ?? `node:${node.id}`;
    const members = units.get(key) ?? [];
    members.push(node);
    units.set(key, members);
  }
  const adjusted = new Map<string, T>();
  for (const group of groups) {
    const key = `group:${group.id}`;
    const members = units.get(key);
    if (!members || members.length < 2 || group.collapsed) continue;
    const ids = new Set(members.map(node => node.id));
    const internal = edges.filter(edge => ids.has(edge.source) && ids.has(edge.target));
    const singles = new Map(members.map(node => [node.id, [node]]));
    const packed = layoutUnits(members, internal, [], singles, 80, 56);
    const rects = members.map(canvasNodeRect);
    const before = groupFrameBounds(rects)!;
    const after = groupFrameBounds(packed.map(canvasNodeRect))!;
    // Preserve compact manual layouts unless resized cards now overlap.
    const overlaps = rects.some((a, i) => rects.some((b, j) => j < i &&
      a.x < b.x + b.width && b.x < a.x + a.width &&
      a.y < b.y + b.height && b.y < a.y + a.height));
    if (!overlaps && after.width * after.height > before.width * before.height * 0.75) continue;
    units.set(key, packed);
    for (const node of packed) adjusted.set(node.id, node);
  }
  return layoutUnits(nodes.map(node => adjusted.get(node.id) ?? node), edges, groups, units, 160, 100);
}

function layoutUnits<T extends LayoutNode>(
  nodes: readonly T[], edges: readonly LayoutEdge[],
  groups: readonly { id: string; collapsed?: boolean }[],
  units: Map<string, T[]>, horizontalGap: number, verticalGap: number,
): T[] {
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
  const groupByKey = new Map<string, (typeof groups)[number]>(groups.map(group => [`group:${group.id}`, group]));
  const boxes = new Map([...units].map(([key, members]) => {
    const group = groupByKey.get(key);
    if (!group) return [key, canvasNodeRect(members[0])] as const;
    // Space from the visible frame, including its title bar and padding.
    const frame = groupFrameBounds(members.map(canvasNodeRect))!;
    return [key, group.collapsed ? { ...frame, ...COLLAPSED_FRAME_SIZE } : frame] as const;
  }));
  const positions = new Map<string, { x: number; y: number }>();
  let x = 0;
  for (const rank of [...new Set(ranks.values())].sort((a, b) => a - b)) {
    const column = [...units.keys()].filter(key => ranks.get(key) === rank);
    let y = 0;
    for (const key of column) {
      positions.set(key, { x, y });
      y += boxes.get(key)!.height + verticalGap;
    }
    x += Math.max(...column.map(key => boxes.get(key)!.width)) + horizontalGap;
  }
  return nodes.map(node => {
    const key = owner.get(node.id)!;
    const box = boxes.get(key)!, position = positions.get(key)!;
    return { ...node, position: { x: position.x + node.position.x - box.x, y: position.y + node.position.y - box.y } };
  });
}
