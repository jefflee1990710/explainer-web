import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvasEdgeSchema, canvasNodeSchema } from '@/model/canvas';
import { findCanvasModel } from '../catalog/model-catalog';
import { affordableStarter, dashboardStarters, starterCost, trialTemplate } from './starter-cards';
import { instantiateCanvasTemplate, isCanvasStarterTemplateId } from './templates';

const prices = { 'first-video': 0.756, 'instagram-reel': 0.72, 'product-ad': 0.72, 'heygen-avatar': 0.506, 'ai-images': 0.036, seedance: 0.8224 };
for (const [id, expected] of Object.entries(prices)) {
  test(`${id}: registered, schema-safe idle graph with priced inputs`, () => {
    assert.ok(isCanvasStarterTemplateId(id));
    const { nodes, edges } = instantiateCanvasTemplate(id, 'sample');
    for (const edge of edges) canvasEdgeSchema.parse(edge);
    for (const node of nodes) {
      canvasNodeSchema.parse(node);
      assert.ok(edges.some(e => e.source === node.id || e.target === node.id));
      if (node.type !== 'model') continue;
      assert.equal(node.data.status, 'idle');
      const spec = findCanvasModel(node.data.modelId ?? '');
      assert.ok(spec?.available);
      assert.ok(spec.presets.includes(node.data.presetId ?? ''));
      for (const port of spec.inputs.filter(p => p.required)) {
        if (port.id === 'prompt' && node.data.prompt) continue;
        assert.ok(edges.some(e => e.target === node.id && e.targetHandle === port.id), port.id);
      }
    }
    assert.equal(starterCost(id), expected);
  });
}

test('five dashboard cards, with distinct trial routes and no inherited keys', () => {
  assert.deepEqual(dashboardStarters().map(card => card.id), Object.keys(prices).slice(0, 5));
  assert.deepEqual(['seedance', 'avatar', 'muse', 'seedream'].map(trialTemplate), ['seedance', 'heygen-avatar', 'first-video', 'ai-images']);
  for (const invalid of [undefined, 'unknown', 'constructor', ['muse','avatar']]) assert.equal(trialTemplate(invalid), undefined);
});

test('first video uses a Muse reference, product requires an upload and avatar follows speech', () => {
  const first = instantiateCanvasTemplate('first-video');
  assert.deepEqual(first.nodes.map(n => n.data.modelId).filter(Boolean), ['openrouter:bytedance-seed/seedream-5-5', 'openrouter:meta/muse-video-2']);
  assert.equal(first.edges.at(-1)?.targetHandle, 'refImages');
  assert.equal(instantiateCanvasTemplate('product-ad').nodes[0].data.mediaKind, 'image');
  const avatar = instantiateCanvasTemplate('heygen-avatar');
  assert.equal(avatar.nodes.at(-1)?.data.durationSeconds, undefined);
  assert.deepEqual(avatar.edges.map(e => e.targetHandle), ['prompt','startImage','refAudio']);
});

test('trial suggests only a ready-to-run starter within the wallet', () => {
  assert.equal(affordableStarter(1)?.id, 'first-video');
  assert.equal(affordableStarter(prices['first-video'])?.id, 'first-video');
  assert.equal(affordableStarter(prices['ai-images'])?.id, 'ai-images');
  assert.equal(affordableStarter(0.0359), undefined);
  assert.equal(affordableStarter(NaN), undefined);
});
