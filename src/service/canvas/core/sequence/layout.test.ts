import { it } from 'node:test';
import assert from 'node:assert/strict';
import { canvasSequenceSchema } from '@/model/canvas-sequence';
import { arrange, cells, pixels, rect, speakerCuts, focusAt } from './layout';

it('parallel presets preserve refs, in points, speeds and valid dimensions', () => {
  const original = canvasSequenceSchema.parse({
    tracks: {
      video: [
        { id: 'a', ref: 'e' },
        { id: 'b', ref: 'f', inSec: 1, speed: 2 },
      ],
    },
  });
  for (const key of ['auto', 'reaction', 'pip', 'split', 'side', 'grid'] as const) {
    const seq = canvasSequenceSchema.parse(arrange(original, key));
    assert.equal(seq.tracks.overlay[0].ref, 'f');
    assert.equal(seq.tracks.overlay[0].inSec, 1);
    assert.equal(seq.tracks.overlay[0].speed, 2);
  }
  assert.equal(original.tracks.video.length, 2);
  assert.equal(
    cells('grid', 9, false)
      .slice(0, 3)
      .reduce((w, r) => w + pixels(r, 1280, 720).w, 0),
    1280,
  );
});
it('switches only on sustained louder audio and tracks focus over time', () => {
  assert.deepEqual(speakerCuts([0.4, 0.5, 0, 0, 0, 0.8, 0.9], [0, 0, 0.6, 0.7, 0, 0, 0]), [
    { start: 1, end: 2.5 },
  ]);
  assert.equal(focusAt({ ...rect(), tracking: [{ at: 1, x: 75, y: 60 }] }, 2).fx, 75);
});
