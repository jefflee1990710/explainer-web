import assert from "node:assert/strict";
import test from "node:test";
import { Position, getBezierPath } from "@xyflow/react";
import { routeCanvasEdge, type EdgeObstacle } from "./canvas-edge-routing";

const edge = { sourceX: 312, sourceY: 100, targetX: 1152, targetY: 100,
  sourcePosition: Position.Right, targetPosition: Position.Left };
const card: EdgeObstacle = { id: "b", x: 576, y: 0, width: 312, height: 400 };

test("A to C routes around intervening measured card B, preserving handle endpoints", () => {
  const result = routeCanvasEdge(edge, [card]);
  assert.notEqual(result.path, getBezierPath(edge)[0]);
  assert.ok(result.points);
  assert.deepEqual(result.points[0], { x: 312, y: 100 });
  assert.deepEqual(result.points.at(-1), { x: 1152, y: 100 });
  assertClear(result.points, [card]);
  assert.ok(result.labelY < card.y || result.labelY > card.y + card.height);
});

test("clear connections keep the exact existing Bezier path and label position", () => {
  const [path, labelX, labelY] = getBezierPath(edge);
  assert.deepEqual(routeCanvasEdge(edge, [{ ...card, y: 500 }]), { path, labelX, labelY });
});

test("branches route around tall cards in multiple columns deterministically", () => {
  const cards = [card, { id: "d", x: 950, y: -200, width: 312, height: 500 },
    { id: "e", x: 576, y: -500, width: 312, height: 400 }];
  const branch = { ...edge, targetX: 1500, targetY: 320 };
  const first = routeCanvasEdge(branch, cards);
  assert.ok(first.points);
  assertClear(first.points, cards);
  assert.deepEqual(routeCanvasEdge(branch, [...cards].reverse()), first);
});

test("backward connections route outside their own endpoint cards", () => {
  const endpoints = [{ id: "source", x: 1000, y: -100, width: 312, height: 800 },
    { id: "target", x: 0, y: 0, width: 312, height: 400 }];
  const route = routeCanvasEdge({ ...edge, sourceX: 1312, targetX: 0 }, [card], endpoints);
  assert.ok(route.points);
  assertClear(route.points, [...endpoints, card]);
});

test("dense canvases use a clear exterior lane without a visibility grid", () => {
  const cards = Array.from({ length: 100 }, (_, i) => ({ ...card, id: String(i), y: i * 440 }));
  const route = routeCanvasEdge(edge, cards);
  assert.ok(route.points);
  assertClear(route.points, cards);
});

test("overlapping cards that enclose a handle retain the existing wire as a bounded fallback", () => {
  const enclosing = { ...card, x: 300, width: 100 };
  assert.equal(routeCanvasEdge(edge, [enclosing]).path, getBezierPath(edge)[0]);
});

function assertClear(points: readonly { x: number; y: number }[], cards: EdgeObstacle[]) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    assert.ok(a.x === b.x || a.y === b.y);
    for (const r of cards) {
      const hit = a.x === b.x
        ? a.x > r.x && a.x < r.x + r.width && Math.max(a.y, b.y) > r.y && Math.min(a.y, b.y) < r.y + r.height
        : a.y > r.y && a.y < r.y + r.height && Math.max(a.x, b.x) > r.x && Math.min(a.x, b.x) < r.x + r.width;
      assert.equal(hit, false, `segment ${JSON.stringify([a, b])} crosses ${r.id}`);
    }
  }
}
