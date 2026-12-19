import assert from "node:assert/strict";
import test from "node:test";
import { groupFrameBounds } from "@/service/canvas/core/groups";
import { canvasNodeRect, COLLAPSED_FRAME_SIZE } from "../groups/group-frames";
import { autoLayoutCanvas, readyForAgentLayout } from "./canvas-auto-layout";

test('agent layout waits for visible card sizes and drags, not collapsed members', () => {
  const visible = { measured: { width: 320, height: 500 } };
  assert.equal(readyForAgentLayout([visible, {}]), false);
  assert.equal(readyForAgentLayout([{ ...visible, dragging: true }]), false);
  assert.equal(readyForAgentLayout([visible, { hidden: true }]), true);
});

const node = (id: string, x = 0, y = 0) => ({ id, position: { x, y }, measured: { width: 320, height: 300 } });

test("connected nodes form columns and disconnected nodes do not overlap", () => {
  const result = autoLayoutCanvas([node("a"), node("b"), node("c")], [{ source: "a", target: "b" }], []);
  assert.ok(result[1].position.x >= result[0].position.x + 320);
  assert.ok(result[2].position.y >= result[0].position.y + 300);
});

test("groups keep member offsets and layout does not mutate input", () => {
  const nodes = [node("a", 50, 70), node("b", 450, 110), node("c")];
  const result = autoLayoutCanvas(nodes, [{ source: "b", target: "c" }], [{ id: "g", memberIds: ["a", "b"] }]);
  assert.equal(result[1].position.x - result[0].position.x, 400);
  assert.equal(result[1].position.y - result[0].position.y, 40);
  assert.ok(result[2].position.x >= result[1].position.x + 320);
  assert.deepEqual(nodes[0].position, { x: 50, y: 70 });
});

test("keeps clear gutters between visible frames and neighboring nodes", () => {
  const groups = [{ id: "g1", memberIds: ["a"] }, { id: "g2", memberIds: ["b"], collapsed: true }];
  const [a, b, c, d] = autoLayoutCanvas([node("a"), node("b"), node("c"), node("d")], [{ source: "b", target: "d" }], groups);
  const first = groupFrameBounds([canvasNodeRect(a)])!;
  const second = { ...groupFrameBounds([canvasNodeRect(b)])!, ...COLLAPSED_FRAME_SIZE };
  assert.ok(second.y - (first.y + first.height) >= 100);
  assert.ok(c.position.y - (second.y + second.height) >= 100);
  assert.ok(d.position.x - (second.x + second.width) >= 160);
});

test("packs sparse scene branches before stacking groups and stays stable on repeat", () => {
  const nodes = [node("a", 940, 17236), node("b", 1342, 15616), node("c", 940, 17776), node("out", 3344, 10032), node("next")];
  const groups = [{ id: "scene", memberIds: ["a", "b", "c", "out"] }];
  const edges = [{ source: "a", target: "b" }, { source: "b", target: "out" }, { source: "c", target: "out" }];
  const result = autoLayoutCanvas(nodes, edges, groups);
  const [a, b, c, out, next] = result.map(n => n.position);
  assert.ok(next.y < 1000 && next.y >= c.y + 300);
  assert.ok(c.y >= a.y + 300 && c.y <= a.y + 370);
  assert.ok(b.x >= a.x + 320 && out.x >= b.x + 320 && out.x - a.x <= 840);
  assert.deepEqual(autoLayoutCanvas(result, edges, groups), result);
  assert.equal(nodes[2].position.y, 17776);
});

test("reflows tall cards even when the original frame is already small", () => {
  const nodes = [node("a", 940, 96), node("c", 1036, 675)].map(n => ({ ...n, measured: { width: 320, height: 750 } }));
  const [a, c] = autoLayoutCanvas(nodes, [], [{ id: "scene", memberIds: ["a", "c"] }]);
  assert.ok(c.position.y >= a.position.y + 750);
});

test("cycles and empty canvases finish with finite positions", () => {
  assert.deepEqual(autoLayoutCanvas([], [], []), []);
  const result = autoLayoutCanvas([node("a"), node("b")], [{ source: "a", target: "b" }, { source: "b", target: "a" }], []);
  assert.ok(result.every(item => Number.isFinite(item.position.x) && Number.isFinite(item.position.y)));
});
