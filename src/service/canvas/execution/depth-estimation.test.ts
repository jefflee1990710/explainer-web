import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { findCanvasModel } from '../catalog/model-catalog';
import { estimateCanvasModelCostUsd, formatCanvasModelCostUsd } from '../catalog/pricing';
import { runPreview } from '@/app/app/canvas/workspace/run-preview';

const raw = { width: 2, height: 1, channels: 1 as const };
test('enabled estimation quotes the fixed compute allowance with standard markup', () => {
  const spec = findCanvasModel('scro:depth-estimation')!;
  assert.equal(spec.available, true);
  assert.notEqual(spec.runtimeStatus, 'unavailable');
  assert.equal(spec.basePriceUsd, 0.018);
  assert.equal(estimateCanvasModelCostUsd(spec), 0.018);
  assert.equal(formatCanvasModelCostUsd(spec), '$0.018');
  const preview = runPreview([{ id: 'map', type: 'model', data: { modelId: spec.id }, position: { x: 0, y: 0 } }], [], [spec], 'all');
  assert.equal(preview.variable, 0);
  assert.equal(preview.estimate, 0.018);
});

test('production runtime uses FAL_KEY and verified near-white polarity', async () => {
  const { depthRuntime } = await import('./depth-estimation');
  const previous = process.env.FAL_KEY;
  try {
    process.env.FAL_KEY = ' test-key ';
    assert.equal(depthRuntime().key, 'test-key');
    assert.equal(depthRuntime().nearWhite, true);
    delete process.env.FAL_KEY;
    assert.equal(depthRuntime().key, '');
  } finally {
    if (previous === undefined) delete process.env.FAL_KEY;
    else process.env.FAL_KEY = previous;
  }
});

test('orientation and normalization preserve full-frame alignment and polarity', async () => {
  const { orientDepthSource, normalizeDepth } = await import('./depth-estimation');
  const jpeg = await sharp({ create: { width: 640, height: 480, channels: 3, background: 'white' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const source = await orientDepthSource(jpeg);
  const { width, height, orientation } = await sharp(source.png).metadata();
  assert.deepEqual([width, height, orientation], [480, 640, undefined]);
  assert.notEqual(source.version, (await orientDepthSource(await sharp(jpeg).rotate().negate().png().toBuffer())).version);
  const map = await sharp(Buffer.from([30, 190]), { raw }).png().toBuffer();
  for (const nearWhite of [true, false]) {
    const png = await normalizeDepth(map, 4, 2, nearWhite);
    const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height], [4, 2]);
    assert.deepEqual([data[0], data[3]], nearWhite ? [0, 255] : [255, 0]);
  }
});

test('rejects depth that becomes flat when downsampled to the source size', async () => {
  const { normalizeDepth } = await import('./depth-estimation');
  const png = await sharp(Buffer.from([255, 0, 0, 0, 0, 0, 0, 0]), {
    raw: { width: 4, height: 2, channels: 1 },
  }).png().toBuffer();
  await assert.rejects(normalizeDepth(png, 2, 1, true), /No depth variation/);
});

test('rejects colour, flat, wrong aspect, non-PNG and excessive pixel counts', async () => {
  const { normalizeDepth, orientDepthSource } = await import('./depth-estimation');
  const map = sharp(Buffer.from([0, 255]), { raw });
  const png = await map.clone().png().toBuffer();
  await assert.rejects(normalizeDepth(await sharp(Buffer.from([255, 0, 0, 0, 0, 0]), { raw: { ...raw, channels: 3 } }).png().toBuffer(), 2, 1, true));
  await assert.rejects(normalizeDepth(await sharp(Buffer.alloc(2), { raw }).png().toBuffer(), 2, 1, true));
  await assert.rejects(normalizeDepth(png, 2, 2, true));
  await assert.rejects(normalizeDepth(await map.clone().jpeg().toBuffer(), 2, 1, true));
  await assert.rejects(normalizeDepth(png, 10000, 5000, true));
  const huge = await sharp({ create: { width: 8001, height: 4000, channels: 3, background: 'black' } }).jpeg().toBuffer();
  await assert.rejects(orientDepthSource(huge));
});
