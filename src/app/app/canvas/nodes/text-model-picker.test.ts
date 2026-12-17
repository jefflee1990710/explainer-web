import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TextModelPicker } from "@/app/app/canvas/nodes/text-model-picker";
import { canvasTextUserRates } from '@/service/canvas/catalog/text-token-price';
import { TEXT_STATIC_MODELS } from "@/service/canvas/catalog/text-models";

test("text model options show the name only and the selected rate stays under the menu", () => {
  const argon = TEXT_STATIC_MODELS.find((spec) => spec.id === "google:gemini-4-argon");
  assert.ok(argon);
  const html = renderToStaticMarkup(
    TextModelPicker({
      spec: argon,
      choices: TEXT_STATIC_MODELS,
      locale: "en",
      isZh: false,
      disabled: false,
      onChange: () => undefined,
    }),
  );
  assert.match(html, /<option value="google:gemini-4-argon"[^>]*>Gemini 4 Argon<\/option>/);
  assert.equal(html.includes("Gemini 4 Argon ·"), false);
  // The selected rate changes across the catalog's pricing windows.
  const rates = canvasTextUserRates(argon.id);
  assert.ok(html.includes(`$${rates.inputUsdPerMillion}/1M in · $${rates.outputUsdPerMillion}/1M out`));
  assert.equal((html.match(/<option /g) ?? []).length, TEXT_STATIC_MODELS.length);
  assert.match(html, /<option value="argolink:gpt-6.3-astra"[^>]*>GPT-6.3 Astra<\/option>/);
  const astra = TEXT_STATIC_MODELS.find(spec => spec.id === 'argolink:gpt-6.3-astra');
  assert.ok(astra);
  const selected = renderToStaticMarkup(TextModelPicker({
    spec: astra, choices: [astra], locale: 'en', isZh: false, disabled: false, onChange: () => undefined,
  }));
  assert.ok(selected.includes('$3.6/1M in · $18/1M out'));
  assert.ok(selected.includes('&gt;272K input tokens (whole request): $7.2/1M in · $27/1M out'));
  assert.deepEqual(astra.inputs.map(port => port.id), ['prompt', 'refImages']);
  assert.equal(astra.inputs.find(port => port.id === 'refImages')?.maxConnections, 8);
});
