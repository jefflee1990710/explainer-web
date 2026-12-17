import assert from "node:assert/strict";
import { test } from "node:test";
import { canvasModelLogo } from "@/app/app/canvas/model-logo";
import { STATIC_CANVAS_MODELS } from "@/service/canvas/catalog/model-catalog";

test("ArgoLink Kling 4.5 resolves the Kling logo", () => {
  assert.deepEqual(canvasModelLogo("kling-4.5-preview"), { src: "/canvas/model-logos/kling.svg", alt: "Kling" });
});

test('Muse Video 2 uses the existing Meta logo', () => {
  assert.deepEqual(canvasModelLogo('meta/muse-video-2'), { src: '/canvas/model-logos/meta.svg', alt: 'Meta' });
});

test("every canvas model resolves a brand mark", () => {
  const missing = STATIC_CANVAS_MODELS.filter((spec) => !canvasModelLogo(spec.providerModelId)).map(
    (spec) => spec.providerModelId,
  );
  assert.deepEqual(missing, []);
});
