import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { findCanvasModel } from '../catalog/model-catalog';
import { formatCanvasModelCostUsd } from '../catalog/pricing';
import { nodeRestrictionIssues } from '../core/model-restrictions';
import { resolveNodeInputs, validateEdgeConnection } from '../core/graph';

test('normal estimation accepts exactly one original, never a depth port or prompt', () => {
  const modelId = 'scro:normal-estimation';
  const spec = findCanvasModel(modelId)!;
  assert.equal(formatCanvasModelCostUsd(spec), '$0.054');
  assert.deepEqual(spec.inputs.map(p => p.id), ['originalImage']);
  const position = { x: 0, y: 0 };
  const target = { id: 'n', type: 'model' as const, data: { modelId }, position };
  const nodes = [target, { id: 'p', type: 'media' as const, position, data: { mediaKind: 'image' as const, mediaUrl: 'p.png' } }];
  const wire = { id: 'w', source: 'p', target: 'n', sourceHandle: 'output', targetHandle: 'originalImage' };
  assert.ok(validateEdgeConnection(nodes, [], wire).valid);
  assert.ok(!validateEdgeConnection(nodes, [], { ...wire, targetHandle: 'depthMap' }).valid);
  assert.ok(nodeRestrictionIssues(target, [], spec).length);
  assert.ok(nodeRestrictionIssues({ ...target, data: { modelId, prompt: 'depth' } }, [wire], spec).length);
  assert.deepEqual(nodeRestrictionIssues(target, [wire], spec), []);
  const view = { ...target, id: 'view', data: { modelId: 'scro:depth-reframe' } };
  const output = { ...wire, source: 'n', target: 'view' };
  assert.ok(!validateEdgeConnection([...nodes, view], [], { ...output, targetHandle: 'depthMap' }).valid);
  assert.ok(validateEdgeConnection([...nodes, view], [], { ...output, targetHandle: 'refImages' }).valid);
  assert.equal(resolveNodeInputs('n', nodes, [wire]).inputs.originalImage, 'p.png');
  assert.ok(!resolveNodeInputs('n', nodes, [wire, { ...wire, id: 'extra' }]).ok);
});

test('normal padding is reversible, RGB intact, even for odd and oversized frames', async () => {
  const { prepareNormalSource, alignNormals } = await import('./normal-estimation');
  for (const [width, height] of [[19, 31], [512, 512], [4033, 2191], [7, 2048]]) {
    const png = await sharp({ create: { width, height, channels: 3, background: '#8050ff' } }).png().toBuffer();
    const padded = await prepareNormalSource({ png, width, height });
    const { width: w, height: h } = padded.imageSize;
    assert.ok(w % 16 === 0 && h % 16 === 0 && Math.max(w, h) <= 2048 && Math.max(w, h) <= 16 * Math.min(w, h));
    const out = await alignNormals(padded.png, width, height);
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height, info.channels], [width, height, 3]);
    assert.deepEqual([...data.subarray(0, 3)], [128, 80, 255]);
    assert.deepEqual([...data.subarray(-3)], [128, 80, 255]);
  }
});

test('normal output rejects unexpected framing, grayscale and non-PNG images', async () => {
  const { alignNormals } = await import('./normal-estimation');
  const image = sharp({ create: { width: 32, height: 32, channels: 3, background: '#8080ff' } });
  await assert.rejects(alignNormals(await image.clone().png().toBuffer(), 33, 32));
  await assert.rejects(alignNormals(await image.clone().greyscale().png().toBuffer(), 32, 32));
  await assert.rejects(alignNormals(await image.clone().jpeg().toBuffer(), 32, 32));
});
