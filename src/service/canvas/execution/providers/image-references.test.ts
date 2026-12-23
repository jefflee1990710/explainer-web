import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasEdge, CanvasNode } from '@/model/canvas';
import { resolveNodeInputs } from '@/service/canvas/core/graph';
import { normalizeOpenRouterImageAspectRatio } from './shared';

test('image dispatch preserves 4:3 and retains the unknown-ratio fallback', () => {
  assert.equal(normalizeOpenRouterImageAspectRatio('4:3'), '4:3');
  assert.equal(normalizeOpenRouterImageAspectRatio('unknown'), '16:9');
});

const position = { x: 0, y: 0 };
const sources: CanvasNode[] = ['shop', 'cup', 'person'].map(id => ({
  id, type: 'media', position, data: { mediaKind: 'image', mediaUrl: `https://example.com/${id}.png` },
}));
function resolve(order: string[], roles?: Record<string, string>) {
  const target: CanvasNode = { id: 'still', type: 'model', position, data: {
    modelId: 'google:gemini-nano-banana-3', prompt: 'Cafe photo', toolParams: { imageReferenceRoles: roles },
  } };
  const edges: CanvasEdge[] = order.map(source => ({ id: source, source, target: target.id, sourceHandle: 'output', targetHandle: 'refImages' }));
  return resolveNodeInputs(target.id, [...sources, target], edges);
}

test('roles follow source nodes across rewires without changing the original brief', () => {
  const roles = { shop: 'background', cup: 'object', person: 'character' };
  const order = ['person', 'shop', 'cup'];
  assert.equal(resolve(order).inputs.prompt, 'Cafe photo');
  const result = resolve(order, roles);
  assert.equal(result.ok, true);
  assert.match(result.inputs.prompt!, /BACKGROUND LOCK: Edit Input image 2/);
  assert.match(result.inputs.prompt!, /Input image 3.*object/);
  assert.match(result.inputs.prompt!, /Input image 1.*character/);
  assert.match(resolve(order.reverse(), roles).inputs.prompt!, /Input image 1.*object/);
  assert.match(resolve(['shop', 'person', 'cup'], roles).inputs.prompt!, /Edit Input image 1/);
});

test('do not silently run with missing, competing or invalid roles', () => {
  for (const roles of [{ shop: 'background' }, { cup: 'background', person: 'background' }, { cup: 'unknown' }] as Record<string, string>[]) {
    assert.equal(resolve(['cup', 'person'], roles).ok, false);
  }
});
