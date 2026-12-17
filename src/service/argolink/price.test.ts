import assert from "node:assert/strict";
import test from "node:test";
import { findCanvasModel } from "@/service/canvas/catalog/model-catalog";
import { estimateCanvasModelCostUsd } from "@/service/canvas/catalog/pricing";
import { argolinkVideoUserUsd } from "@/service/argolink/price";

test("unpriced ArgoLink models cannot borrow MAGI-2 pricing", () => {
  assert.throws(() => argolinkVideoUserUsd("argolink:unknown"), /no verified video price/);
});

test("Kling 4.5 quotes full 1080p at $0.2837 per second through 45 seconds", () => {
  const spec = findCanvasModel("argolink:kling-4.5-preview");
  assert.ok(spec);
  assert.equal(spec.provider, "argolink");
  assert.deepEqual(spec.inputs.map(port => port.id), ["prompt", "startImage", "endImage"]);
  assert.equal(estimateCanvasModelCostUsd(spec), 1.4185);
  assert.equal(estimateCanvasModelCostUsd(spec, { durationSeconds: 45 }), 12.7665);
  assert.equal(argolinkVideoUserUsd(spec.id, { durationSeconds: 99 }), 12.7665);
  assert.equal(argolinkVideoUserUsd(spec.id, { durationSeconds: 1 }), 1.1348);
});

test("MAGI-2 bills ArgoLink's $0.068 per second plus 80 percent", () => {
  assert.equal(argolinkVideoUserUsd("magi-2", { durationSeconds: 5 }), 0.612);
  assert.equal(argolinkVideoUserUsd("magi-2", { durationSeconds: 4 }), 0.4896);
  assert.equal(argolinkVideoUserUsd("magi-2", { durationSeconds: 30 }), 3.672);
  const spec = findCanvasModel("argolink:magi-2");
  assert.ok(spec);
  assert.equal(spec.provider, "argolink");
  assert.equal(estimateCanvasModelCostUsd(spec), 0.612);
  assert.equal(estimateCanvasModelCostUsd(spec, { durationSeconds: 12, referenceImages: 10 }), 1.4688);
  assert.equal(estimateCanvasModelCostUsd(spec, { durationSeconds: 1 }), 0.4896);
});
