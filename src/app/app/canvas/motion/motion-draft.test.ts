import assert from 'node:assert/strict';
import test from 'node:test';
import { motionSvg } from '@/service/canvas/core/motion/scene';
import { addLayer, editFrame, validated } from './motion-draft';

test('adding layers avoids ID collisions without changing the saved source', () => {
  const source = validated({ elements: [{ id: 'text-2', type: 'text', text: 'Original' }] });
  assert.ok(source);
  const elements = (['text', 'circle', 'rect'] as const).map(type => addLayer(source, type, true));
  assert.equal(elements[0].id, 'text-3');
  assert.ok(validated({ ...source, elements: [...source.elements, ...elements] }));
  assert.equal(source.elements.length, 1);
  assert.equal(source.elements[0].text, 'Original');
});

test('editing absolute keyframes uses seconds and preserves independent tracks and source', () => {
  const scene = validated({ elements: [{ type: 'circle', x: 20, r: 10, keyframes: [{ time: 4, x: 100 }] }] });
  assert.ok(scene);
  const circle = scene.elements[0];
  const inserted = editFrame(circle, 2, { y: 10 });
  const changed = editFrame(inserted, 2, { opacity: 0.5 });
  assert.deepEqual(changed.keyframes, [{ time: 2, y: 10, opacity: 0.5 }, { time: 4, x: 100 }]);
  assert.match(motionSvg({ ...scene, elements: [changed] }, 2), /translate\(60 10\)/);
  assert.deepEqual(editFrame(changed, 2, null), circle);
  assert.equal(editFrame(circle, 4, null).keyframes, undefined);
  assert.equal(circle.keyframes?.length, 1);
});

test('invalid geometry and markup cannot enter the editor', () => {
  assert.equal(validated({ elements: [{ type: 'script' }] }), null);
  assert.equal(validated({ elements: [{ type: 'circle', r: -1 }] }), null);
});
