import assert from 'node:assert/strict';
import test from 'node:test';
import { buildArgolinkImageRequest, submitArgolinkImage } from './image';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import { estimateCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';
import { supportsImageRoles } from '@/service/canvas/core/image-reference-roles';
import { modelRestrictions } from '@/service/canvas/core/model-restrictions';

const input = { model: 'gpt-image-2', prompt: 'Studio portrait', aspectRatio: '16:9' };
for (const model of ['gpt-image-2', 'gpt-image-2.5-flare', 'gpt-image-2.5-sunburst', 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']) {
  test(`${model} offers edits, consistent resolution tiers and per-image quotes`, () => {
    const spec = findCanvasModel(`argolink:${model}`)!;
    assert.equal(spec.category, 'image');
    assert.ok(supportsImageRoles(spec));
    assert.equal(spec.inputs.find(p => p.id === 'refImages')?.maxConnections, 16);
    assert.equal(modelRestrictions(spec).defaultResolution, '2k');
    assert.equal(spec.basePriceUsd, 0.027);
    for (const resolution of ['1k', '2k', '4k'] as const) {
      const expected = resolution === '4k' && !model.startsWith('gpt-image-2.6') ? 0.036 : 0.027;
      assert.equal(estimateCanvasModelCostUsd(spec, { resolution, referenceImages: 16 }), expected);
      for (const aspectRatio of spec.presets) {
        const { body, url } = buildArgolinkImageRequest({ ...input, model, aspectRatio, resolution });
        assert.equal(url, 'https://argolink.io/v1/images/generations');
        assert.equal(body.model, model);
        assert.equal(body.n, 1);
        assert.equal(body.images, undefined);
        const [w, h] = body.size.split('x').map(Number);
        const [a, b] = aspectRatio.split(':').map(Number);
        assert.ok(Math.abs(w / h - a / b) < 0.001);
        const edge = Math.max(w, h);
        assert.equal(edge > 2048 ? '4k' : edge > 1024 ? '2k' : '1k', resolution);
      }
    }
  });
}

test('edits preserve wire order and return the temporary image for Blob storage', async () => {
  const referenceImageUrls = Array.from({length: 16}, (_, i) => `https://example.test/${i}.png`);
  const result = await submitArgolinkImage({ ...input, referenceImageUrls }, async (url, body) => {
    assert.equal(url, 'https://argolink.io/v1/images/edits');
    assert.deepEqual(JSON.parse(body), {model: input.model, prompt: 'Studio portrait\n\n16:9 composition.', size: '2048x1152', quality: 'auto', n: 1, response_format: 'url', images: referenceImageUrls.map(image_url => ({image_url}))});
    return { data: [{url: 'https://example.test/result.png'}] };
  }, 'test');
  assert.equal(result.images?.[0].url, 'https://example.test/result.png');
});

test('rejects token billing, invalid inputs and missing provider output', async () => {
  assert.throws(() => buildArgolinkImageRequest({...input, model: 'gpt-image-2.6-flare-token'}));
  assert.throws(() => buildArgolinkImageRequest({...input, prompt: ' '}));
  assert.throws(() => buildArgolinkImageRequest({...input, referenceImageUrls: Array(17).fill('https://example.test/a')}));
  await assert.rejects(submitArgolinkImage(input, async () => ({data: []}), 'test'), /未回傳/);
  await assert.rejects(submitArgolinkImage(input, async () => ({}), ''), /API_KEY/);
});
