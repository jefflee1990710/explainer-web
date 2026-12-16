import assert from "node:assert/strict";
import test from "node:test";
import { groupFrameBounds } from "@/service/canvas/core/groups";
import { canvasNodeRect, COLLAPSED_FRAME_SIZE } from "../groups/group-frames";
import { autoLayoutCanvas } from "./canvas-auto-layout";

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

test("cycles and empty canvases finish with finite positions", () => {
  assert.deepEqual(autoLayoutCanvas([], [], []), []);
  const result = autoLayoutCanvas([node("a"), node("b")], [{ source: "a", target: "b" }, { source: "b", target: "a" }], []);
  assert.ok(result.every(item => Number.isFinite(item.position.x) && Number.isFinite(item.position.y)));
});
