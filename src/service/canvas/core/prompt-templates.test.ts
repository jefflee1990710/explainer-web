import assert from 'node:assert/strict';
import test from 'node:test';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import { templateKind } from './prompt-templates';

test('HeyGen avatar nodes have no motion template dropdown', () => {
  for (const id of [
    'openrouter:heygen/avatar-iv',
    'openrouter:heygen/heygen-avatar-6',
    'openrouter:heygen/heygen-avatar-6-turbo',
  ]) {
    const spec = findCanvasModel(id);
    assert.ok(spec, id);
    assert.equal(templateKind(spec), undefined, id);
  }
});

test('Talking Head node uses avatar motion templates', () => {
  const spec = findCanvasModel('scro:talking-head-clip');
  assert.ok(spec);
  assert.equal(templateKind(spec), 'avatar');
});

test('only Talking Head offers a node prompt preset, including image, video and text models', async () => {
  const { STATIC_CANVAS_MODELS } = await import('@/service/canvas/catalog/model-catalog');
  for (const spec of STATIC_CANVAS_MODELS) {
    assert.equal(templateKind(spec), spec.id === 'scro:talking-head-clip' ? 'avatar' : undefined, spec.id);
  }
});
