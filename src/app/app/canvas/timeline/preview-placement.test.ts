import test from 'node:test';
import assert from 'node:assert/strict';
import { rect } from '@/service/canvas/core/sequence/layout';
import { regionSchema } from '@/model/canvas-sequence';
import { dragBox } from './preview-placement';

test('all four handles keep the opposite corner and aspect ratio', () => {
  for (const corner of ['nw','ne','sw','se'] as const) {
    const west = corner.includes('w'), north = corner.includes('n');
    const r = dragBox(rect(20,20,40,20), corner, west ? -20 : 20, north ? -10 : 10, true);
    assert.deepEqual(r, rect(west ? 0 : 20, north ? 10 : 20, 60,30));
    regionSchema.parse(dragBox(r, corner, 500, 500, true));
  }
});

test('regions stay inside the frame; ordinary media keeps overscan and can shrink vertically', () => {
  assert.deepEqual(dragBox(rect(20,20,40,20), undefined, -90, 100, true), rect(0,80,40,20));
  assert.equal(dragBox(rect(), 'se', 0, -30, false).w, 70);
  assert.equal(dragBox(rect(), undefined, -10, 0, false).x, -10);
});
