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
