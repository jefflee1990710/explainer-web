import assert from 'node:assert/strict';
import test from 'node:test';
import { STATIC_CANVAS_MODELS as catalog } from '@/service/canvas/catalog/model-catalog';
import { sketchDefaults, sketchModelPatch, sketchModels, sketchResolutions } from './sketch-options';

import { nodeRestrictionIssues } from '@/service/canvas/core/model-restrictions';

test('the canvas accepts every ratio offered by the sketch image model', () => {
  const data = sketchDefaults(catalog);
  const spec = catalog.find(m => m.id === data.modelId)!;
  data.toolParams!.sketchUrl = 'https://abc.public.blob.vercel-storage.com/canvas/uploads/user_1/drawing.png';
  for (const ratio of seed.presets) {
    const patch = sketchModelPatch(seed, { ...data, aspectRatio: ratio as typeof data.aspectRatio });
    assert.deepEqual(nodeRestrictionIssues({ id: 'sketch', type: 'model', position: { x: 0, y: 0 }, data: { ...data, ...patch } }, [], spec, catalog), []);
  }
});

const seedId = 'openrouter:bytedance-seed/seedream-5-5';
const seed = catalog.find(model => model.id === seedId)!;

test('new sketches prefer Seedream, use an available fallback and handle an empty catalog', () => {
  assert.equal(sketchDefaults(catalog).toolParams?.imageModelId, seedId);
  assert.equal(sketchDefaults([{ ...seed, runtimeStatus: 'unavailable' }]).toolParams?.imageModelId, undefined);
  assert.equal(sketchDefaults([catalog.find(s => s.id === 'google:gemini-nano-banana-2.1')!]).toolParams?.imageModelId, 'google:gemini-nano-banana-2.1');
  assert.equal(sketchDefaults([]).modelId, 'scro:sketch-to-image');
});

test('provider-specific presets stay on the image job and do not invalidate the sketch node', () => {
  const target = catalog.find(m => m.id === 'mentalok:minimax-h3-image')!;
  assert.equal(sketchModelPatch(target, {}).presetId, undefined);
});

test('counts the drawing plus uploaded and wired references against the target model', () => {
  assert.equal(sketchModels([seed], 7).length, 1);
  assert.equal(sketchModels([seed], 8).length, 0);
  assert.equal(sketchModels(catalog, 1).some(s => s.id.includes('recraft-v4.1-pro')), false);
});

test('model switch preserves saved artwork, references and style while normalizing unsupported settings', () => {
  const params = { sketchUrl: 'drawing', referenceUrl: 'ref', styleId: 'auto' };
  const patch = sketchModelPatch(seed, { toolParams: params, aspectRatio: '9:16', resolution: '4k' });
  assert.deepEqual(patch.toolParams, { ...params, imageModelId: seedId });
  assert.equal(patch.aspectRatio, '9:16');
  assert.equal(patch.resolution, '2k');
  assert.deepEqual(sketchResolutions(seed), ['1k', '2k']);
  assert.equal(sketchModelPatch({ ...seed, supportsResolution: false }, patch).resolution, undefined);
});
