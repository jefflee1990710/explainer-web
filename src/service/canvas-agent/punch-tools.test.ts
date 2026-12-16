import assert from "node:assert/strict";
import { test } from "node:test";
import { STATIC_CANVAS_MODELS } from "@/service/canvas/catalog/model-catalog";
import { expectedNodeMedia } from "@/service/canvas/core/edit-media";
import { EDIT_TOOL_HANDLERS } from "./edit-tools";
import { PUNCH_TOOL_HANDLERS, PUNCH_TOOL_SCHEMAS } from "./punch-tools";
import { CANVAS_AGENT_TOOL_HANDLERS as H } from "./tools";
import { CANVAS_AGENT_MAX_ADDED_NODES, createWorkingGraph } from "./working-graph";

const { auto_punch: punch } = PUNCH_TOOL_HANDLERS;
const input = { sourceId: "clip", punches: [{ atSec: 1 }, { atSec: 4, durationSec: 2, zoomPct: 140, xPct: 0, yPct: 80 }] };

function graph() {
  let id = 0;
  const url = "https://example.com/clip.mp4";
  const g = createWorkingGraph({
    nodes: [{ id: "clip", type: "media", position: { x: 0, y: 0 }, data: {
      label: "clip", mediaKind: "video", mediaUrl: url, outputMeta: { url, durationSec: 6 },
    } }],
    edges: [], catalog: STATIC_CANVAS_MODELS, assets: [], nextId: () => String(++id),
  });
  const downstream = H.add_model_node(g, { modelId: "ffmpeg:export", wires: [{ sourceId: "clip", targetPort: "video" }] });
  return { g, downstream: downstream.nodeId };
}

const snapshot = ({ nodes, edges, groups, ops, addedNodes }: ReturnType<typeof graph>["g"]) =>
  structuredClone({ nodes, edges, groups, ops, addedNodes });

test("auto_punch inserts independent Motion cards in chronological order and keeps downstream video", () => {
  const { g, downstream } = graph();
  const result = punch(g, H, { ...input, punches: [...input.punches].reverse() });
  assert.equal(result.error, undefined);
  const cards = g.nodes.filter(n => n.data.modelId === "ffmpeg:motion");
  assert.deepEqual(result.nodeIds, cards.map(n => n.id));
  assert.deepEqual(cards.map(n => n.data.toolParams), [
    { ffmpegMotionPreset: "punch", ffmpegStartSec: 1, ffmpegEndSec: 2, ffmpegZoomPct: 120, ffmpegXPct: 50, ffmpegYPct: 50 },
    { ffmpegMotionPreset: "punch", ffmpegStartSec: 4, ffmpegEndSec: 6, ffmpegZoomPct: 140, ffmpegXPct: 0, ffmpegYPct: 80 },
  ]);
  const [first, last] = cards;
  assert.equal(result.nodeId, last.id);
  assert.deepEqual(g.edges.map(e => [e.source, e.target]), [["clip", first.id], [first.id, last.id], [last.id, downstream]]);
  assert.equal(expectedNodeMedia(g, last.id)?.durationSec, 6);
});

test("rejects invalid counts, values, overlapping or closely spaced punches and overruns atomically", () => {
  const { g } = graph();
  const before = snapshot(g);
  for (const punches of [[], Array(9).fill({ atSec: 0 }), [{ atSec: -1 }], [{ atSec: 0, zoomPct: 201 }]]) {
    assert.equal(PUNCH_TOOL_SCHEMAS.auto_punch.safeParse({ ...input, punches }).success, false);
  }
  for (const punches of [[{ atSec: 0 }, { atSec: 0.9 }], [{ atSec: 0 }, { atSec: 1.49 }], [{ atSec: 5.1 }]]) {
    assert.ok(punch(g, H, { ...input, punches }).error);
    assert.deepEqual(snapshot(g), before);
  }
  g.addedNodes = CANVAS_AGENT_MAX_ADDED_NODES - 1;
  assert.ok(punch(g, H, input).error);
  assert.deepEqual(snapshot(g), { ...before, addedNodes: g.addedNodes });
});

test("uses the split B duration and wires only the selected port", () => {
  const { g } = graph();
  const split = EDIT_TOOL_HANDLERS.split_clip(g, H, { sourceId: "clip", atSec: 4 });
  const source = { sourceId: split.nodeId as string, sourcePort: "video-b" };
  assert.ok(punch(g, H, { ...source, punches: [{ atSec: 1.1 }] }).error);
  const result = punch(g, H, { ...source, punches: [{ atSec: 1 }] });
  assert.equal(result.error, undefined);
  assert.equal(g.edges.find(e => e.target === result.nodeId)?.sourceHandle, "video-b");
});

test("a late partial wiring error discards all inserted nodes, stale marks and rewires", () => {
  const { g } = graph();
  const before = snapshot(g);
  let calls = 0;
  const result = punch(g, { ...H, add_model_node(draft, args) {
    const created = H.add_model_node(draft, args);
    return ++calls === 2 ? { ...created, error: "wire failed" } : created;
  } }, input);
  assert.equal(calls, 2);
  assert.match(String(result.error), /wire failed/);
  assert.deepEqual(snapshot(g), before);
});
