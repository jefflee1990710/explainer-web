import { getBezierPath, Position, type GetBezierPathParams } from "@xyflow/react";

export type EdgeObstacle = { id: string; x: number; y: number; width: number; height: number };
type Point = { x: number; y: number };
type Route = { path: string; labelX: number; labelY: number; points?: Point[] };
const CLEARANCE = 18;

function intersects(a: Point, b: Point, r: EdgeObstacle): boolean {
  let low = 0, high = 1;
  for (const axis of ["x", "y"] as const) {
    const min = r[axis], max = min + (axis === "x" ? r.width : r.height);
    const delta = b[axis] - a[axis];
    if (delta === 0) {
      if (a[axis] <= min || a[axis] >= max) return false;
    } else {
      const t1 = (min - a[axis]) / delta, t2 = (max - a[axis]) / delta;
      low = Math.max(low, Math.min(t1, t2));
      high = Math.min(high, Math.max(t1, t2));
    }
  }
  return low < high;
}

function stub(point: Point, position: Position): Point {
  return { x: point.x + (position === Position.Right ? CLEARANCE : position === Position.Left ? -CLEARANCE : 0),
    y: point.y + (position === Position.Bottom ? CLEARANCE : position === Position.Top ? -CLEARANCE : 0) };
}

export function routeCanvasEdge(edge: GetBezierPathParams, obstacles: readonly EdgeObstacle[], endpoints: readonly EdgeObstacle[] = []): Route {
  const [path, labelX, labelY] = getBezierPath(edge);
  const original = { path, labelX, labelY };
  if (!obstacles.length) return original;
  // React Flow's cubic path contains its control points; subdivision tests their convex hulls.
  const numbers = path.match(/-?\d*\.?\d+(?:e[+-]?\d+)?/gi)?.map(Number);
  if (!numbers || numbers.length !== 8) return original;
  const curve = Array.from({ length: 4 }, (_, i) => ({ x: numbers[i * 2], y: numbers[i * 2 + 1] }));
  const padded = obstacles.map(r => ({ ...r, x: r.x - CLEARANCE, y: r.y - CLEARANCE,
    width: r.width + CLEARANCE * 2, height: r.height + CLEARANCE * 2 }));
  if (!padded.some(r => curveHits(curve, r, 0))) return original;
  const start = { x: edge.sourceX, y: edge.sourceY }, end = { x: edge.targetX, y: edge.targetY };
  const from = stub(start, edge.sourcePosition ?? Position.Bottom);
  const to = stub(end, edge.targetPosition ?? Position.Top);
  const clear = (a: Point, b: Point) => !padded.some(r => intersects(a, b, r));
  if (!clear(start, from) || !clear(to, end)) return original;
  // Endpoint cards constrain the detour, but not the short handle-to-clearance segments.
  padded.push(...endpoints.map(r => ({ ...r, x: r.x - CLEARANCE, y: r.y - CLEARANCE,
    width: r.width + CLEARANCE * 2, height: r.height + CLEARANCE * 2 })));

  // Try exterior lanes first: linear work even for a large canvas.
  const top = Math.min(from.y, to.y, ...padded.map(r => r.y));
  const bottom = Math.max(from.y, to.y, ...padded.map(r => r.y + r.height));
  const candidates = [top, bottom].map(y => [from, { x: from.x, y }, { x: to.x, y }, to]);
  let best = candidates.filter(p => p.every((v, i) => i === 0 || clear(p[i - 1], v)))
    .sort((a, b) => length(a) - length(b))[0];

  // shortcut: bound the visibility grid, use exterior lanes on dense canvases; upgrade to a spatial router if needed.
  if (padded.length <= 28) {
    const xs = [...new Set([from.x, to.x, ...padded.flatMap(r => [r.x, r.x + r.width])])].sort((a,b) => a-b);
    const ys = [...new Set([from.y, to.y, ...padded.flatMap(r => [r.y, r.y + r.height])])].sort((a,b) => a-b);
    const route = gridRoute(from, to, xs, ys, clear, best ? length(best) : Infinity);
    if (route) best = route;
  }
  if (!best) return original;
  const points = [start, ...best, end].filter((p, i, all) => i === 0 || p.x !== all[i - 1].x || p.y !== all[i - 1].y);
  const total = length(points);
  let remaining = total / 2;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], distance = length([a, b]);
    if (remaining <= distance) {
      // 使用 Bezier 曲線將折線轉換為平滑路徑
      const smoothPath = smoothPolyline(points);
      return { path: smoothPath, points,
        labelX: a.x + (b.x - a.x) * remaining / distance,
        labelY: a.y + (b.y - a.y) * remaining / distance };
    }
    remaining -= distance;
  }
  return original;
}

function length(points: Point[]): number {
  return points.slice(1).reduce((sum, p, i) => sum + Math.abs(p.x - points[i].x) + Math.abs(p.y - points[i].y), 0);
}

function curveHits(p: Point[], r: EdgeObstacle, depth: number): boolean {
  if (Math.max(...p.map(v => v.x)) <= r.x || Math.min(...p.map(v => v.x)) >= r.x + r.width ||
      Math.max(...p.map(v => v.y)) <= r.y || Math.min(...p.map(v => v.y)) >= r.y + r.height) return false;
  if (depth === 8) return true;
  const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const a = mid(p[0], p[1]), b = mid(p[1], p[2]), c = mid(p[2], p[3]);
  const d = mid(a, b), e = mid(b, c), f = mid(d, e);
  return curveHits([p[0], a, d, f], r, depth + 1) || curveHits([f, e, c, p[3]], r, depth + 1);
}

function smoothPolyline(points: Point[]): string {
  if (points.length < 2) return `M${points[0].x},${points[0].y}`;
  if (points.length === 2) return `M${points[0].x},${points[0].y} L${points[1].x},${points[1].y}`;
  
  const radius = 12; // 圓角半徑
  let path = `M${points[0].x},${points[0].y}`;
  
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];
    
    // 計算兩段線的方向向量
    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const len1 = Math.sqrt(dx1 * dx1 + dy1 * dy1);
    
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const len2 = Math.sqrt(dx2 * dx2 + dy2 * dy2);
    
    // 實際圓角半徑不能超過線段長度的一半
    const r = Math.min(radius, len1 / 2, len2 / 2);
    
    // 計算圓角起點和終點
    const startX = curr.x - (dx1 / len1) * r;
    const startY = curr.y - (dy1 / len1) * r;
    const endX = curr.x + (dx2 / len2) * r;
    const endY = curr.y + (dy2 / len2) * r;
    
    // 畫直線到圓角起點，然後用二次 Bezier 曲線畫圓角
    path += ` L${startX},${startY} Q${curr.x},${curr.y} ${endX},${endY}`;
  }
  
  // 最後一段直線
  path += ` L${points[points.length - 1].x},${points[points.length - 1].y}`;
  return path;
}

function gridRoute(from: Point, to: Point, xs: number[], ys: number[], clear: (a: Point, b: Point) => boolean, limit: number): Point[] | undefined {
  const index = (p: Point) => ys.indexOf(p.y) * xs.length + xs.indexOf(p.x);
  const point = (i: number) => ({ x: xs[i % xs.length], y: ys[Math.floor(i / xs.length)] });
  const start = index(from), end = index(to), count = xs.length * ys.length;
  const distances = new Float64Array(count).fill(Infinity), previous = new Int32Array(count).fill(-1);
  const open = new Set([start]);
  distances[start] = 0;
  while (open.size) {
    let current = -1, score = Infinity;
    for (const i of open) {
      const p = point(i), cost = distances[i] + Math.abs(p.x - to.x) + Math.abs(p.y - to.y);
      if (cost < score) { current = i; score = cost; }
    }
    if (current < 0 || score >= limit) return undefined;
    if (current === end) {
      const result: Point[] = [];
      for (let i = end; i !== -1; i = previous[i]) result.push(point(i));
      return result.reverse();
    }
    open.delete(current);
    const x = current % xs.length, y = Math.floor(current / xs.length);
    for (const next of [x > 0 ? current - 1 : -1, x + 1 < xs.length ? current + 1 : -1,
      y > 0 ? current - xs.length : -1, y + 1 < ys.length ? current + xs.length : -1]) {
      if (next < 0) continue;
      const a = point(current), b = point(next), distance = distances[current] + length([a, b]);
      if (distance >= distances[next] || !clear(a, b)) continue;
      distances[next] = distance;
      previous[next] = current;
      open.add(next);
    }
  }
}
