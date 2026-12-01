import assert from "node:assert/strict";
import test from "node:test";
import type { CanvasAgentGraph } from "@/model/canvas-agent";
import { graphDelta, reconcileGraph, reverseDelta } from "./reconcile";
const base: CanvasAgentGraph = {
  nodes: [
    {
      id: "n",
      type: "prompt",
      position: { x: 0, y: 0 },
      data: { text: "before" },
    },
  ],
  edges: [],
};
const edited = structuredClone(base);
edited.nodes[0].data.text = "assistant";
const delta = graphDelta(base, edited);
test("in-flight autosave response keeps edits made after dispatch; the next save persists them", () => {
  const local = structuredClone(base);
  local.nodes[0].data.text = "typed while waiting";
  const remote = structuredClone(edited);
  remote.nodes[0].position.x = 21;
  const pending = reconcileGraph(remote, graphDelta(base, local), {
    preferIncoming: true,
  });
  assert.equal(pending.conflicts, 1);
  assert.equal(pending.graph.nodes[0].data.text, "typed while waiting");
  assert.equal(pending.graph.nodes[0].position.x, 21);
  assert.deepEqual(
    reconcileGraph(remote, graphDelta(remote, pending.graph)).graph,
    pending.graph,
  );
});
test("undo inserts a removed clip wire back at its original index", () => {
  const wire = (id: string) => ({
    id,
    source: "n",
    target: "n",
    sourceHandle: id,
    targetHandle: "in",
  });
  const before = { ...base, edges: [wire("first"), wire("second")] };
  const after = { ...before, edges: [wire("second")] };
  assert.deepEqual(
    reconcileGraph(after, reverseDelta(graphDelta(before, after))).graph.edges,
    before.edges,
  );
});
test("a deleted member prevents an undo that would restore only half a group", () => {
  const group = {
    id: "g",
    title: "group",
    color: "lime" as const,
    kind: "custom" as const,
    memberIds: ["n", "gone"],
  };
  const r = reconcileGraph(base, {
    groups: [{ id: "g", after: group }],
    edges: [],
    nodes: [],
  });
  assert.ok(r.conflicts);
});
test("reloaded inverse restores only assistant fields, keeping user movement", () => {
  const live = structuredClone(edited);
  live.nodes[0].position.x = 91;
  const result = reconcileGraph(
    live,
    reverseDelta(JSON.parse(JSON.stringify(delta))),
  );
  assert.equal(result.conflicts, 0);
  assert.equal(result.graph.nodes[0].data.text, "before");
  assert.equal(result.graph.nodes[0].position.x, 91);
});
test("overlapping edit wins over stale replay or undo", () => {
  const live = structuredClone(base);
  live.nodes[0].data.text = "mine";
  for (const d of [delta, reverseDelta(delta)]) {
    const r = reconcileGraph(live, d);
    assert.ok(r.conflicts);
    assert.deepEqual(r.graph.nodes, live.nodes);
  }
});
test("undo refuses to remove a newly connected assistant node", () => {
  const added = structuredClone(edited.nodes[0]);
  added.id = "added";
  const graph = { ...base, nodes: [...base.nodes, added] };
  const inverse = reverseDelta(graphDelta(base, graph));
  const live = {
    ...graph,
    edges: [
      {
        id: "later",
        source: "n",
        sourceHandle: "out",
        target: "added",
        targetHandle: "in",
      },
    ],
  };
  const r = reconcileGraph(live, inverse);
  assert.ok(r.conflicts);
  assert.deepEqual(r.graph.nodes, live.nodes);
});
