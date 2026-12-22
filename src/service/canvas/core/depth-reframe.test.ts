import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CanvasEdge, CanvasNode } from '@/model/canvas';
import { findCanvasModel } from '../catalog/model-catalog';
import { canvasModelDisplayName } from '../catalog/model-names';
import { resolveNodeInputs, validateEdgeConnection } from './graph';
import { nodeRestrictionIssues } from './model-restrictions';

import { reframeRatio } from './depth-reframe';

test('recognizes nearest standard ratios within 1% without accepting arbitrary crops', () => {
  for (const [width, height, expected] of [
    [1920, 1080, '16:9'], [1024, 576, '16:9'], [1024, 577, '16:9'],
    [1360, 768, '16:9'], [768, 1360, '9:16'], [1000, 667, '3:2'],
    [1376, 768, '16:9'], [768, 1376, '9:16'],
    [176, 100, '16:9'], [1600, 891, '16:9'], [891, 1600, '9:16'],
    [1759, 1000, undefined], [1600, 890, undefined], [890, 1600, undefined],
    [99, 100, '1:1'], [100, 99, '1:1'], [9899, 10000, undefined], [10000, 9899, undefined],
    [1000, 1005, '1:1'], [1000, 1006, '1:1'], [1344, 768, undefined],
    [1200, 700, undefined], [0, 0, undefined], [-16, -9, undefined],
    [Infinity, 1080, undefined], [NaN, 1080, undefined], [16.1, 9, undefined],
    [1, 1, undefined],
  ] as const) assert.equal(reframeRatio(width, height), expected, `${width}x${height}`);
});

const position = { x: 0, y: 0 };
const estimation: CanvasNode = { id: 'estimate', type: 'model', position, data: { modelId: 'scro:depth-estimation' } };
const reframe: CanvasNode = { id: 'view', type: 'model', position, data: { modelId: 'scro:depth-reframe' } };
const nodes: CanvasNode[] = [estimation, reframe,
  { id: 'original', type: 'media', position, data: { mediaKind: 'image', mediaUrl: 'photo.png' } },
  { id: 'map', type: 'media', position, data: { mediaKind: 'image', mediaUrl: 'depth.png' } },
  { id: 'coat', type: 'media', position, data: { mediaKind: 'image', mediaUrl: 'coat.png', toolParams: { outfitPart: 'top' } } },
  { id: 'person', type: 'character', position, data: { outputUrl: 'person.png' } },
];
function wire(source: string, targetHandle: string, target = 'view'): CanvasEdge {
  return { id: `${source}-${targetHandle}`, source, sourceHandle: 'output', target, targetHandle };
}
const pair = [wire('map', 'depthMap'), wire('original', 'originalImage')];

test('rejects stale depth even at matching dimensions; accepts aligned external maps', async () => {
  const { validateDepthPair } = await import('./depth-reframe');
  const a = { width: 640, height: 480, version: 'v2' };
  assert.ok(validateDepthPair(a, { ...a, derivedFrom: 'v1' }));
  assert.ok(validateDepthPair(a, { ...a, width: 320 }));
  assert.equal(validateDepthPair(a, { ...a, version: 'external' }), null);
  assert.equal(validateDepthPair(a, { ...a, version: 'map1', derivedFrom: 'v2' }), null);
  assert.ok(validateDepthPair({ ...a, height: 0 }, { ...a, height: 0 }));
  assert.ok(validateDepthPair(a, { ...a, version: '' }));
});

test('requires single image wires and keeps known depth output out of generation references', () => {
  for (const edge of [...pair, wire('original', 'originalImage', 'estimate')]) {
    assert.ok(validateEdgeConnection(nodes, [], edge).valid);
    assert.equal(validateEdgeConnection(nodes, [edge], edge).valid, false);
    assert.equal(validateEdgeConnection(nodes, [edge], { ...edge, source: 'coat' }).valid, false);
  }
  assert.equal(validateEdgeConnection(nodes, [], wire('map', 'depthMap', 'estimate')).valid, false);
  assert.equal(validateEdgeConnection(nodes, [], wire('estimate', 'refImages')).valid, false);
  assert.ok(validateEdgeConnection(nodes, [], wire('estimate', 'depthMap')).valid);
});

test('rejects reusing an external depth map as a reference in either wiring order or a stored graph', () => {
  const depth = wire('map', 'depthMap');
  const ref = wire('map', 'refImages');
  assert.equal(validateEdgeConnection(nodes, [depth], ref).valid, false);
  assert.equal(validateEdgeConnection(nodes, [ref], depth).valid, false);
  const stored = resolveNodeInputs('view', nodes, [...pair, ref]);
  assert.ok(!stored.ok);
  assert.match(stored.reason ?? '', /depthMap/);
  assert.deepEqual(stored.inputs.refImages, []);
});

test('stored graphs cannot pass depth as the original or silently select one of two originals', () => {
  const saved = nodes.map(node => node === estimation ? { ...node, data: { ...node.data, outputUrl: 'known-depth.png' } } : node);
  for (const edges of [
    [wire('map', 'depthMap'), wire('estimate', 'originalImage')],
    [wire('map', 'depthMap'), wire('map', 'originalImage')],
    [...pair, wire('coat', 'originalImage')],
  ]) {
    assert.equal(resolveNodeInputs('view', saved, edges).ok, false);
  }
});

test('resolves reversed wires by handle and retains outfit provenance independently of character locks', () => {
  const result = resolveNodeInputs('view', nodes, [...pair, wire('coat', 'refImages'), wire('person', 'refImages')]);
  assert.ok(result.ok);
  assert.equal(result.inputs.originalImage, 'photo.png');
  assert.equal(result.inputs.depthMap, 'depth.png');
  assert.deepEqual(result.inputs.refImages, ['coat.png', 'person.png']);
  assert.deepEqual(result.inputs.reframeRefRoles, ['outfit', 'character']);
  assert.equal(result.inputs.characterRefPositions, undefined);
  const outfitOnly = resolveNodeInputs('view', nodes, [...pair, wire('coat', 'refImages')]);
  assert.deepEqual(outfitOnly.inputs.reframeRefRoles, ['outfit']);
  assert.ok(resolveNodeInputs('view', nodes, pair).ok);
  assert.ok(resolveNodeInputs('estimate', nodes, [wire('original', 'originalImage', 'estimate')]).ok);
});

test('allows partial planning, waits for pending outputs and gates direct submission including provider aliases', () => {
  const pending = resolveNodeInputs('view', nodes, [wire('estimate', 'depthMap')]);
  assert.ok(!pending.ok);
  assert.deepEqual(pending.missingUpstreamNodeIds, ['estimate']);
  assert.deepEqual(pending.missingRequiredFields, ['originalImage', 'depthMap']);
  for (const node of [estimation, reframe]) {
    const spec = findCanvasModel(node.data.modelId!);
    assert.ok(spec);
    assert.notEqual(canvasModelDisplayName(spec, 'zh-Hant'), spec.name);
    assert.equal(spec.available, node === estimation);
    assert.deepEqual(nodeRestrictionIssues(node, [], spec, undefined, false), []);
    assert.match(nodeRestrictionIssues(node, [], spec).join(), /originalImage/);
    const wires = node === estimation ? [wire('original', 'originalImage', 'estimate')] : pair;
    for (const modelId of [spec.id, spec.providerModelId]) {
      const issues = nodeRestrictionIssues({ ...node, data: { modelId } }, wires, spec);
      if (node === estimation) assert.deepEqual(issues, []);
      else assert.match(issues.join(), /snapshot/i);
    }
  }
});
