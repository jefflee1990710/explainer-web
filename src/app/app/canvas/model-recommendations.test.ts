import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { imageOutput, promptPort, refImagesPort, startImagePort, videoOutput, refAudioPort } from '@/service/canvas/catalog/ports';
import { recommendModels, sortByCost } from './model-recommendations';

function model(id: string, price: number, extra: Partial<CanvasModelSpec> = {}): CanvasModelSpec {
  return { id, provider: 'scro', providerModelId: id, name: id, category: 'image', inputs: [promptPort()], output: imageOutput(), presets: [], defaultPresetId: '', basePriceUsd: price, available: true, ...extra };
}
const cheap = model('cheap', 0.02);
const quality = model('quality', 0.1, { supportsResolution: true, inputs: [promptPort(), refImagesPort(3)] });

test('draft uses cost, quality uses controls, auto respects a compatible preference', () => {
  const picks = recommendModels([cheap, quality], 'image', 'quality');
  assert.equal(picks.draft, cheap);
  assert.equal(picks.quality, quality);
  assert.equal(picks.auto, quality);
  assert.equal(recommendModels([cheap, quality], 'image', 'cheap').auto, cheap);
  assert.equal(recommendModels([cheap, quality], 'reference').auto, quality);
});

test('unavailable, hidden and missing required inputs override preferences', () => {
  const avatar = model('avatar', 1, { category: 'video', output: videoOutput(), inputs: [startImagePort(true), refAudioPort(true)] });
  const models = [avatar, { ...cheap, available: false }, { ...cheap, runtimeStatus: 'unavailable' as const }, { ...quality, hiddenInSidebar: true }];
  assert.equal(recommendModels(models, 'image', 'cheap').auto, undefined);
  assert.equal(recommendModels(models, 'animate', 'avatar').auto, undefined);
  assert.equal(recommendModels(models, 'avatar').auto, avatar);
});

test('ready models take precedence over busy preferences and unknown status is disclosed', () => {
  const busy = { ...cheap, runtimeStatus: 'busy' as const };
  assert.equal(recommendModels([busy, quality], 'image', 'cheap').auto, quality);
  assert.equal(recommendModels([{ ...cheap, available: undefined }], 'image').uncertain, true);
});

test('unknown charges sort last in both directions without mutating catalog', () => {
  const unknown = model('unknown', NaN);
  const models = [unknown, quality, cheap];
  assert.deepEqual(sortByCost(models, 'asc'), [cheap, quality, unknown]);
  assert.deepEqual(sortByCost(models, 'desc'), [quality, cheap, unknown]);
  assert.equal(models[0], unknown);
});
