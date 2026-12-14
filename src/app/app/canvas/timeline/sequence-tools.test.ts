import assert from 'node:assert/strict';
import { it } from 'node:test';
import { canvasSequenceSchema } from '@/model/canvas-sequence';
import { kenBurns, overlayAt, switchFormat, textMotionAt } from '@/service/canvas/core/sequence/variants';
import { generateTranscriptCut, transcriptCues } from './sequence-transcript-model';

const seq = canvasSequenceSchema.parse({ tracks: { video: [{ id: 'a', ref: 'v', speed: 2, outSec: 24 }], overlay: [{ id: 'o', kind: 'image', startSec: 1, x: 0, keyframes: [{ sec: 2, x: 80, y: 15, scalePct: 45, opacity: 0 }] }] } });
it('samples local keyframes from the base transform and holds the last point', () => {
  const layer = seq.tracks.overlay[0]!;
  assert.equal(layer.keyframes?.length, 1);
  assert.deepEqual(overlayAt(layer, 2), { x: 40, y: 10, scalePct: 35, opacity: 0.5, rotationDeg: 0 });
  assert.equal(overlayAt(layer, 4).opacity, 0);
});
it('eases into each rotation and keeps Ken Burns crops covering the frame', () => {
  const layer = seq.tracks.overlay[0]!;
  const point = { ...layer.keyframes![0]!, rotationDeg: 180, easing: 'ease-out' as const };
  assert.equal(overlayAt({ ...layer, keyframes: [point] }, 2).rotationDeg, 135);
  for (const preset of ['zoom-in','zoom-out','pan-left','pan-right'] as const) {
    const saved = canvasSequenceSchema.parse({ tracks: { overlay: [{ ...layer, ...kenBurns(preset, 4) }] } }).tracks.overlay[0]!;
    assert.equal(saved.cover, true);
    for (const time of [1,2,3,4,5]) {
      const { x,y,scalePct } = overlayAt(saved, time);
      assert.ok(x <= 0 && y <= 0 && x + scalePct >= 100 && y + scalePct >= 100);
    }
  }
});
it('fades and lifts titles in layer time, shortening both ends for short titles', () => {
  const layer = canvasSequenceSchema.parse({ tracks: { overlay: [{ id: 't', kind: 'text', startSec: 2, endSec: 2.5, textAnimation: 'rise' }] } }).tracks.overlay[0]!;
  assert.deepEqual(textMotionAt(layer, 2.125, 8), { opacity: 0.5, offsetPct: 3 });
  assert.deepEqual(textMotionAt(layer, 2.25, 8), { opacity: 1, offsetPct: 0 });
  assert.equal(textMotionAt(layer, 2.375, 8).opacity, 0.5);
});
it('allows a transparent starting point for fade-ins and rejects duplicate times', () => {
  const layer = seq.tracks.overlay[0]!;
  const point = { ...layer.keyframes![0]!, opacity: 1 };
  const parse = (keyframes: typeof point[]) => canvasSequenceSchema.safeParse({ tracks: { overlay: [{ ...layer, opacity: 0, keyframes }] } });
  const result = parse([point]);
  assert.ok(result.success);
  assert.equal(overlayAt(result.data.tracks.overlay[0]!, 2).opacity, 0.5);
  assert.equal(parse([point, point]).success, false);
});
it('persists independent format edits through serialization without recursive copies', () => {
  const wide = switchFormat(seq, '16:9');
  const original = switchFormat(canvasSequenceSchema.parse({ ...wide, captionOverride: 'wide' }), '9:16');
  assert.equal(original.captionOverride, undefined);
  assert.equal(switchFormat(original, '16:9').captionOverride, 'wide');
  assert.equal(original.versions?.length, 1);
  assert.ok(!('versions' in original.versions[0]!));
});
const cues = [{ start: 1, end: 4, text: 'Introduction' }, { start: 6, end: 9, text: 'Why 99%?' }];
it('keeps whole sentences by mode and retimes speed-adjusted source windows', () => {
  const clean = { ...seq, tracks: { ...seq.tracks, overlay: [] } };
  for (const mode of ['rough', 'highlight'] as const) {
    const cut = generateTranscriptCut(clean, {}, cues, mode, 3);
    assert.ok('seq' in cut);
    const start = mode === 'rough' ? 1 : 6;
    assert.deepEqual(cut.seq.tracks.video.map(c => [c.inSec, c.outSec]), [[start * 2, (start + 3) * 2]]);
    assert.deepEqual(transcriptCues(cut.seq, '').map(c => [c.start, c.end]), [[0, 3]]);
  }
  assert.deepEqual(generateTranscriptCut(clean, {}, cues, 'rough', 2), { error: 'budget' });
  assert.deepEqual(generateTranscriptCut(clean, {}, cues.slice().reverse(), 'rough', 10), { error: 'captions' });
});
