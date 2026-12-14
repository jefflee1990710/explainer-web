import assert from "node:assert/strict";
import test from "node:test";
import {
  createPoster,
  fitFormat,
  addTemplate,
  defaultBrand,
  hitLayer,
  reorder,
  strokePoint,
  imageLayer,
} from "./image-composer-model";

test("large sources stay proportional and fit a bounded export surface", () => {
  const doc = createPoster(8000, 4000);
  assert.deepEqual([doc.width, doc.height], [4096, 2048]);
  assert.equal(createPoster(900, 1200).height, 1200);
});

test("editable template inherits brand styles and preserves underlying layers", () => {
  const base = createPoster(1000, 1000);
  const doc = addTemplate(base, { ...defaultBrand, font: "Georgia", color: "#ff0044" });
  assert.equal(base.layers.length, 1);
  assert.equal(doc.layers[0], base.layers[0]);
  assert.ok(doc.layers.some((l) => l.kind === "text" && l.font === "Georgia"));
  assert.ok(doc.layers.some((l) => l.kind === "shape" && l.color === "#ff0044"));
  assert.deepEqual(JSON.parse(JSON.stringify(doc)), doc);
});

test("formats cover with the source and preserve product proportions and relative center", () => {
  const doc = createPoster(1600, 900);
  const product = imageLayer(doc, "Product", "data:image/png;base64,a", 400, 200);
  doc.layers.push(product);
  const next = fitFormat(doc, 1080, 1920);
  const [base, item] = next.layers;
  assert.equal(base.h, 1920);
  assert.ok(base.x < 0);
  assert.equal(item.w / item.h, 2);
  assert.equal(item.x + item.w / 2, 540);
  assert.equal(item.y + item.h / 2, 960);
  assert.equal(doc.width, 1600);
  const restored = fitFormat(next, 1600, 900);
  assert.ok(Math.abs(restored.layers[0].w - 1600) < 1e-8);
  assert.ok(Math.abs(restored.layers[1].w - product.w) < 1e-8);
});

test("hit testing follows visible z-order and layer-relative mask points survive movement", () => {
  const doc = createPoster(1000, 1000);
  const layer = imageLayer(doc, "Logo", "logo", 100, 100);
  doc.layers.push(layer);
  assert.equal(hitLayer(doc, 500, 500)?.id, layer.id);
  assert.ok(strokePoint(layer, 500, 500).every((v) => Math.abs(v - 0.5) < 1e-10));
  assert.equal(hitLayer(reorder(doc, layer.id, -1), 500, 500)?.id, "source");
  assert.equal(reorder(doc, layer.id, 1), doc);
  layer.hidden = true;
  assert.equal(hitLayer(doc, 500, 500)?.id, "source");
});
