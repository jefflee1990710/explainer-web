import assert from "node:assert/strict";
import test from "node:test";
import type { CanvasMediaKind, CanvasNode } from "@/model/canvas";
import { CANVAS_TEXT_FLASH_ID, TEXT_STATIC_MODELS } from "@/service/canvas/catalog/text-models";
import { compareItems, selectOutput, analyzerModels, createAnalyzer } from "./canvas-compare";

const media = (id: string, kind: CanvasMediaKind = "image"): CanvasNode => ({
  id, type: "media", position: { x: 10, y: 20 }, data: { mediaKind: kind, mediaUrl: `https://example.com/${id}` },
});
const models = TEXT_STATIC_MODELS;
const itemsFor = (...nodes: CanvasNode[]) => compareItems(nodes, nodes.map(n => n.id), models);

test("compare follows selection order, skips empty and text nodes, preserves a zero charge", () => {
  const result: CanvasNode = { ...media("b"), type: "model", data: { outputKind: "image", outputUrl: "https://example.com/result", lastCostUsd: 0 } };
  const empty = { ...media("empty"), data: {} };
  const prompt: CanvasNode = { ...media("prompt"), type: "prompt", data: { text: "hello" } };
  const items = compareItems([media("a"), result, empty, prompt], ["b", "empty", "prompt", "a", "a"], models);
  assert.deepEqual(items.map(i => i.node.id), ["b", "a"]);
  assert.equal(items[0].costUsd, 0);
  assert.equal(items[0].estimated, false);
  assert.equal(items[1].costUsd, undefined);
  const { nodes: [copy], edges } = selectOutput(items, items[0], false);
  assert.equal(copy.type, "media");
  assert.notEqual(copy.id, result.id);
  assert.equal(copy.data.mediaUrl, result.data.outputUrl);
  assert.equal(copy.data.mediaKind, "image");
  assert.equal(copy.data.lastCostUsd, undefined);
  assert.deepEqual(edges, []);
});

test("analyzer connects every compatible input in order and stays unexecuted", () => {
  const items = itemsFor(media("a"), media("v", "video"), media("b"), media("s", "audio"));
  const choices = analyzerModels(items, models);
  assert.equal(choices[0].id, CANVAS_TEXT_FLASH_ID);
  assert.ok(choices.every(m => m.provider === "google"));
  const result = createAnalyzer(items, items, choices[0], models, false)!;
  assert.deepEqual(result.edges.map(e => [e.source, e.targetHandle]), [["a", "refImages"], ["v", "video"], ["b", "refImages"], ["s", "refAudio"]]);
  assert.ok(result.edges.every(e => e.target === result.nodes[0].id && e.sourceHandle === "output"));
  assert.equal(result.nodes[0].data.presetId, "chat");
  assert.ok(result.nodes[0].data.prompt);
  assert.equal(result.nodes[0].data.lastJobId, undefined);
});

test("never truncates unsupported comparisons and still offers single-item analysis", () => {
  const videos = itemsFor(media("v", "video"), media("w", "video"));
  assert.deepEqual(analyzerModels(videos, models), []);
  assert.equal(createAnalyzer(videos, videos, models[0], models, false), null);
  assert.equal(createAnalyzer(videos, [videos[1]], models[0], models, true)?.edges[0].source, "w");
  const images = itemsFor(...Array.from({ length: 9 }, (_, i) => media(String(i))));
  assert.deepEqual(analyzerModels(images, models), []);
  assert.ok(analyzerModels(images.slice(1), models).some(m => m.provider === "argolink"));
  assert.deepEqual(analyzerModels(images.slice(1), [{ ...models[0], available: false }]), []);
});
