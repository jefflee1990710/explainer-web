import assert from "node:assert/strict";
import test from "node:test";
import { OPENROUTER_STATIC_MODELS } from "@/service/canvas/catalog/openrouter-minimax-models";
import { estimateCanvasModelCostUsd } from "@/service/canvas/catalog/pricing";
import { nodeRestrictionIssues } from "@/service/canvas/core/model-restrictions";
import { submitOpenRouterCanvasVideo } from "./generate";
import { openRouterImageUserUsd, openRouterVideoUserPerSecondUsd, openRouterVideoUserUsd } from "./media-price";
import { OPENROUTER_MEGAPIXEL_SECOND_SKUS } from "./media-price-skus";

test("Muse Image bills one output with no reference surcharge", () => {
  assert.equal(openRouterImageUserUsd("openrouter:meta/muse-image", { referenceImages: 10 }), 0.018);
  assert.throws(() => openRouterImageUserUsd("unknown/image"), /no verified image price/);
});

const upscale = "black-forest-labs/flux-video-upscale";
test("FLUX rates are USD per megapixel-second", () => {
  assert.deepEqual(OPENROUTER_MEGAPIXEL_SECOND_SKUS[upscale], { precise: 0.035, creative: 0.05 });
});

for (const model of [upscale, "alibaba/wan-2.6", "alibaba/wan-2.7", "kwaivgi/kling-v3.0-std", "kwaivgi/kling-v3.0-pro", "kwaivgi/kling-video-o1"]) {
  test(`${model} remains readable but rejects quotes and submission`, async () => {
    const spec = OPENROUTER_STATIC_MODELS.find(s => s.providerModelId === model);
    assert.ok(spec);
    assert.equal(spec.available, false);
    assert.equal(spec.hiddenInSidebar, true);
    assert.equal(estimateCanvasModelCostUsd(spec), 0);
    const issue = model === upscale ? /megapixel-second/ : /no verified video price/;
    assert.throws(() => openRouterVideoUserPerSecondUsd(model), issue);
    assert.throws(() => openRouterVideoUserUsd(spec.id, { durationSeconds: 5 }), issue);
    const issues = nodeRestrictionIssues({ id: "n", type: "model", position: { x: 0, y: 0 }, data: { modelId: spec.id } }, [], spec);
    assert.match(issues.join(" "), issue);
    await assert.rejects(submitOpenRouterCanvasVideo({ model, aspectRatio: "16:9" }, {
      fetch: async () => assert.fail("No network calls for unavailable SKUs"),
    }), issue);
  });
}
