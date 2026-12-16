import assert from "node:assert/strict";
import { test } from "node:test";
import { FFMPEG_STATIC_MODELS } from "@/service/canvas/catalog/ffmpeg-models";
import { CANVAS_MODEL_LOCAL_NAMES } from "@/service/canvas/catalog/model-names";
import { FFMPEG_PARAM_FIELDS } from "./ffmpeg-param-field-table";

// A node needs matching controls and assistant parameters to be useful in both editors.
for (const name of ["motion", "callout", "blur", "audio-enhance", "layout", "loop", "scene-detect"]) {
  const id = `ffmpeg:${name}`;
  test(`${id} is available and editable from the canvas`, () => {
    const models = FFMPEG_STATIC_MODELS.filter((spec) => spec.id === id);
    assert.equal(models.length, 1, id);
    const spec = models[0]!;
    assert.ok(spec.available && CANVAS_MODEL_LOCAL_NAMES[id]);
    assert.equal(spec.basePriceUsd, 0);
    const fields = FFMPEG_PARAM_FIELDS[id] ?? [];
    assert.ok(fields.length > 0);
    assert.deepEqual(fields.map((f) => f.key).sort(), spec.toolParams?.map((p) => p.key).sort());
    for (const field of fields) {
      const param = spec.toolParams?.find((p) => p.key === field.key);
      if (param?.kind === "enum") assert.deepEqual(new Set(field.options?.map(([value]) => value)), new Set(param.values));
    }
  });
}
