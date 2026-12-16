import assert from "node:assert/strict";
import test from "node:test";
import { findCanvasModel } from "@/service/canvas/catalog/model-catalog";
import { estimateCanvasModelCostUsd } from "@/service/canvas/catalog/pricing";
import { argolinkVideoUserUsd } from "@/service/argolink/price";

test("Kling 4.5 quotes full 1080p at $0.2364 per second through 45 seconds", () => {
  const spec = findCanvasModel("argolink:kling-4.5-preview");
  assert.ok(spec);
  assert.equal(spec.provider, "argolink");
  assert.deepEqual(spec.inputs.map(port => port.id), ["prompt", "startImage", "endImage"]);
  assert.equal(estimateCanvasModelCostUsd(spec), 1.182);
  assert.equal(estimateCanvasModelCostUsd(spec, { durationSeconds: 45 }), 10.638);
  assert.equal(argolinkVideoUserUsd(spec.id, { durationSeconds: 99 }), 10.638);
  assert.equal(argolinkVideoUserUsd(spec.id, { durationSeconds: 1 }), 0.9456);
});

test("MAGI-2 bills ArgoLink's $0.068 per second plus 50 percent", () => {
  assert.equal(argolinkVideoUserUsd("magi-2", { durationSeconds: 5 }), 0.51);
  assert.equal(argolinkVideoUserUsd("magi-2", { durationSeconds: 4 }), 0.408);
  assert.equal(argolinkVideoUserUsd("magi-2", { durationSeconds: 30 }), 3.06);
  const spec = findCanvasModel("argolink:magi-2");
  assert.ok(spec);
  assert.equal(spec.provider, "argolink");
  assert.equal(estimateCanvasModelCostUsd(spec), 0.51);
  assert.equal(estimateCanvasModelCostUsd(spec, { durationSeconds: 12, referenceImages: 10 }), 1.224);
  assert.equal(estimateCanvasModelCostUsd(spec, { durationSeconds: 1 }), 0.408);
});
