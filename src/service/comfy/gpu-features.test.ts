import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GPU_FEATURES_CLOSED_ERROR,
  gpuFeaturesClosed,
  gpuFeaturesClosedResult,
  isGpuCanvasModelId,
  isGpuCanvasTemplateId,
} from "./gpu-features";

test("GPU user features stay closed", () => {
  assert.equal(gpuFeaturesClosed(), true);
  assert.deepEqual(gpuFeaturesClosedResult(), { ok: false, error: GPU_FEATURES_CLOSED_ERROR });
  assert.equal(isGpuCanvasModelId("scro:swap-render"), true);
  assert.equal(isGpuCanvasModelId("scro:life"), false);
  assert.equal(isGpuCanvasTemplateId("teleport"), true);
  assert.equal(isGpuCanvasTemplateId("explainer"), false);
});
