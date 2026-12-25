import test from "node:test";
import assert from "node:assert/strict";
import type { CanvasNode } from "@/model/canvas";
import { STATIC_CANVAS_MODELS as models } from "@/service/canvas/catalog/model-catalog";
import { validateEdgeConnection } from "@/service/canvas/core/graph";
import { SETTINGS_HANDLE } from "@/service/canvas/core/settings/types";
import { smartChoices, starterGraph } from "./smart-connection";

const position = { x: 42, y: 51 };
const image: CanvasNode = { id: "still", type: "media", data: { mediaKind: "image" }, position };
const video: CanvasNode = {
  id: "clip",
  type: "model",
  data: { modelId: "openrouter:bytedance/seedance-2.5" },
  position,
};
const from = { nodeId: "still", type: "source", id: "output" } as const;
const to = { nodeId: "clip", type: "target", id: "startImage" } as const;

test("output drag labels compatible paid actions without amounts, retaining distinct image roles", () => {
  const choices = smartChoices(from, position, [image], [], models, false);
  assert.ok(choices[0].recommended);
  const clips = choices.filter((c) => c.node.data.modelId === video.data.modelId);
  assert.deepEqual(clips.map((c) => c.edge.targetHandle).sort(), ["endImage", "refImages", "startImage"]);
  assert.equal(clips[0].price, "Paid");
  assert.ok(clips.every(clip => !clip.price.includes("$")));
  for (const { node, edge } of choices) {
    assert.equal(edge.source, "still");
    assert.equal(edge.target, node.id);
    assert.equal(validateEdgeConnection([image, node], [], edge, models).valid, true);
  }
});

test('image drops offer all seven motion tools with the same defaults as sidebar creation', () => {
  const choices = smartChoices(from, position, [image], [], models, true);
  for (const slug of ['hyperframes', 'svg-image', 'svg-animation', 'kinetic-text', 'animated-chart', 'ui-animation', 'svg-refine']) {
    const choice = choices.find(c => c.node.data.modelId === `scro:${slug}`);
    assert.ok(choice, slug);
    assert.equal(choice.edge.targetHandle, 'refImages');
    assert.equal(choice.node.data.aspectRatio, '16:9');
    const video = slug !== 'svg-image' && slug !== 'svg-refine';
    assert.equal(choice.node.data.resolution, video ? '720p' : '2k');
    assert.equal(choice.node.data.durationSeconds, video ? 5 : undefined);
    assert.equal(choice.price, '付費');
  }
});

test("video and audio outputs recommend compatible next steps", () => {
  for (const mediaKind of ["video", "audio"] as const) {
    const choices = smartChoices(from, position, [{ ...image, data: { mediaKind } }], [], models, true);
    assert.ok(choices[0].recommended, mediaKind);
  }
});

test("input drag makes upstream nodes and refuses a newly occupied port or missing anchor", () => {
  const choices = smartChoices(to, position, [video], [], models, false);
  assert.ok(choices.length);
  for (const { node, edge } of choices) {
    assert.equal(edge.source, node.id);
    assert.equal(edge.targetHandle, "startImage");
    assert.equal(edge.target, "clip");
    assert.equal(validateEdgeConnection([node, video], [], edge, models).valid, true);
  }
  assert.deepEqual(smartChoices(to, position, [video], [choices[0].edge], models, false), []);
  assert.deepEqual(smartChoices(to, position, [], [], models, false), []);
});

test("text and settings inputs support free manual nodes and filter unavailable models", () => {
  const unavailable = models.map((m) => ({ ...m, available: false }));
  for (const [id, type] of [
    ["prompt", "prompt"],
    [SETTINGS_HANDLE, "settings"],
  ]) {
    const choices = smartChoices({ ...to, id }, position, [video], [], unavailable, true);
    assert.deepEqual(
      choices.map((c) => c.node.type),
      [type],
    );
  }
});

test("ad uses a connected editable image and video, with no partial graph if unavailable", () => {
  const graph = starterGraph("ad", models, false)!;
  assert.equal(graph.nodes.length, 2);
  assert.ok(graph.nodes.every((n) => n.data.prompt && n.data.status === "idle"));
  assert.equal(graph.edges.length, 1);
  assert.equal(graph.edges[0].targetHandle, "startImage");
  assert.equal(validateEdgeConnection(graph.nodes, [], graph.edges[0], models).valid, true);
  assert.equal(starterGraph("ad", [], false), null);
  for (const task of ["image", "video", "character"] as const)
    assert.equal(starterGraph(task, models, true)?.nodes.length, 1);
});
