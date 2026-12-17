import assert from "node:assert/strict";
import test from "node:test";
import { higgsfieldProvider } from "./higgsfield";
import { canvasProviderAdapter } from "./index";
import type { CanvasExecutorDeps } from "../jobs/deps";
import type { CanvasDispatchContext } from "./types";

const ctx = {
  spec: { providerModelId: "kling-video/v4.5-preview", defaultDurationSeconds: 5 },
  node: { data: { aspectRatio: "21:9", durationSeconds: 3, resolution: "1080p" } },
  inputs: { prompt: "paper boat", refImages: [], videos: [] },
} as unknown as CanvasDispatchContext;

test("Higgsfield registry and precharge credential validation use injected dependencies", () => {
  assert.equal(canvasProviderAdapter("higgsfield"), higgsfieldProvider);
  assert.match(higgsfieldProvider.credentialError!(ctx.spec, {} as CanvasExecutorDeps)!, /HF_CREDENTIALS/);
  assert.equal(higgsfieldProvider.credentialError!(ctx.spec, { hasHiggsfieldKey: () => true } as CanvasExecutorDeps), undefined);
  assert.equal(higgsfieldProvider.validateInputs!(ctx.spec, ctx.node, ctx.inputs).ok, true);
  assert.equal(higgsfieldProvider.validateInputs!(ctx.spec, ctx.node, { ...ctx.inputs, videos: ["https://cdn.example/ref.mp4"] }).ok, false);
});

test("Higgsfield dispatch preserves exact ratio, duration and resolution before shared failure settlement", async () => {
  let called = false;
  await assert.rejects(higgsfieldProvider.dispatch({
    ...ctx,
    resolved: {
      submitHiggsfieldCanvasVideo: async (input) => {
        called = true;
        assert.equal(input.aspectRatio, "21:9");
        assert.equal(input.durationSeconds, 3);
        assert.equal(input.resolution, "1080p");
        return { request_id: "id", status: "failed", error: "mock rejection" };
      },
    } as CanvasExecutorDeps,
  }), /mock rejection/);
  assert.equal(called, true);
});
