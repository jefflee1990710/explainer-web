import assert from 'node:assert/strict';
import test from 'node:test';
import { boardSize, editHistory, saveSketch, type History } from './sketch-board-core';

test('keeps landscape and portrait proportions and falls back to square for invalid ratios', () => {
  assert.deepEqual(boardSize('16:9'), { width: 1280, height: 720 });
  assert.deepEqual(boardSize('9:16'), { width: 720, height: 1280 });
  for (const ratio of ['auto', '0:9', '1:0', '1:2:3']) assert.deepEqual(boardSize(ratio), { width: 1280, height: 1280 });
});

test('clear can be undone and redone; new strokes discard the redo branch', () => {
  const stroke = { color: '#123456', size: 4, points: [{ x: 3, y: 5 }] };
  const start: History = { past: [], future: [] };
  const marked = editHistory(start, stroke);
  const cleared = editHistory(marked, 'clear');
  const undone = editHistory(cleared, 'undo');
  assert.deepEqual(undone.past, [stroke]);
  assert.deepEqual(editHistory(undone, 'redo'), cleared);
  const next = editHistory(undone, stroke);
  assert.deepEqual(next.future, []);
  assert.deepEqual(next.past, [stroke, stroke]);
});

// A single white or marked pixel is enough to exercise the export decision.
function surface(white: boolean, blob: Blob | null = new Blob(['png'])) {
  return {
    width: 1, height: 1,
    getContext: () => ({ getImageData: () => ({ data: Uint8ClampedArray.of(255, white ? 255 : 0, 255, 255) }) }),
    toBlob: (done: BlobCallback) => done(blob),
  } as unknown as HTMLCanvasElement;
}

test('blank paper clears the URL without encoding or uploading', async () => {
  assert.equal(await saveSketch(surface(true, null), async () => assert.fail()), '');
});

test('uploads one PNG and returns its URL; propagates upload and encoding failures', async () => {
  const files: File[] = [];
  const result = await saveSketch(surface(false), async file => {
    files.push(file);
    return { ok: true, url: 'https://example.com/sketch.png' };
  });
  assert.equal(result, 'https://example.com/sketch.png');
  assert.equal(files.length, 1);
  assert.equal(files[0].type, 'image/png');
  assert.match(files[0].name, /\.png$/);
  await assert.rejects(saveSketch(surface(false), async () => ({ ok: false, error: 'offline' })), /offline/);
  await assert.rejects(saveSketch(surface(false, null), async () => assert.fail()), /PNG/);
});
