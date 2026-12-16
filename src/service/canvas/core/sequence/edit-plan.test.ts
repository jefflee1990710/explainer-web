import assert from 'node:assert/strict';
import test from 'node:test';
import { canvasSequenceSchema } from '@/model/canvas-sequence';
import { parseSrt } from '../captions';
import { compileSequenceEdit, sequenceEditPlanSchema, type SequenceEditPlan } from './edit-plan';
import { placeClips } from './timeline';

const summary = 'Edit';
const span = { startSec: 6, endSec: 7 };
const highlights = [{ startSec: 1, endSec: 3, title: 'A' }, { startSec: 6, endSec: 9, title: 'B' }];
function fixture(plan: Partial<SequenceEditPlan>) {
  return {
    seq: canvasSequenceSchema.parse({ tracks: {
      video: [{ id: 'a', ref: 'v', inSec: 1, outSec: 11, speed: 2 }, { id: 'b', ref: 'w', muted: true }],
      overlay: [{ kind: 'text', id: 'old', text: 'old', ...span }],
      audio: [{ id: 's', ref: 'audio', startSec: 6, inSec: 2, outSec: 3 }],
    } }),
    startSec: 0, endSec: 10, auto: true, durations: { v: 11, w: 5, audio: 10 },
    kinds: { v: 'video', w: 'video', img: 'image', audio: 'audio' },
    plan: { summary, ...plan }, captionsText: '1\n00:00:05,500 --> 00:00:07,000\nHi',
  };
}
function success(input: ReturnType<typeof fixture>) {
  const result = compileSequenceEdit(input);
  assert.ok('seq' in result, 'error' in result ? result.error : '');
  return result.seq;
}

test('Ask only appends inside the region and leaves existing items and captions untouched', () => {
  const input = { ...fixture({ effects: [{ kind: 'blur', ...span }], broll: [{ ref: 'img', ...span }],
    sounds: [{ ref: 'audio', gainDb: -10, ...span }], titles: [{ text: 'New', ...span }] }), auto: false, ...span };
  const before = structuredClone(input);
  const seq = success(input);
  assert.deepEqual(input, before);
  assert.deepEqual(seq.tracks.video, before.seq.tracks.video);
  assert.deepEqual(seq.tracks.overlay[0], before.seq.tracks.overlay[0]);
  assert.deepEqual(seq.tracks.audio[0], before.seq.tracks.audio[0]);
  assert.equal(seq.captionOverride, undefined);
  assert.equal(seq.effects?.[0].startSec, 6);
  assert.equal(seq.tracks.overlay[1].cover, true);
  assert.equal(seq.tracks.overlay[2].endSec, 7);
  assert.equal(seq.tracks.audio[1].outSec, 1);
  assert.equal(seq.tracks.audio[1].gainDb, -10);
});

test('strict schema and atomic rollback on invalid refs, scopes, cuts, duration or track overflow', () => {
  assert.equal(sequenceEditPlanSchema.safeParse({ summary, unknown: true }).success, false);
  assert.equal(sequenceEditPlanSchema.safeParse({ summary, titles: [{ ...span, text: 'Hi', id: 'bad' }] }).success, false);
  for (const input of [
    { ...fixture({ highlights }), auto: false }, { ...fixture({ beatCuts: [3] }), startSec: 1 },
    { ...fixture({ effects: [{ kind: 'motion', ...span }] }), startSec: 6.1, auto: false },
    fixture({ highlights: [...highlights, { ...span, title: 'overlap' }] }), fixture({ highlights, beatCuts: [2] }),
    fixture({ highlights, titles: [{ text: 'gap', startSec: 3, endSec: 4 }] }),
    fixture({ titles: [{ text: 'ok', ...span }], sounds: [{ ref: 'missing', ...span }] }),
    fixture({ sounds: [{ ref: 'img', ...span }] }), fixture({ broll: [{ ref: 'audio', ...span }] }),
    fixture({ titles: Array(12).fill({ text: 'overflow', ...span }) }), fixture({ beatCuts: [6] }),
    fixture({ titles: [{ text: 'bad', startSec: 6, endSec: 6 }] }), fixture({}),
    fixture({ beatCuts: [5, 7] }), fixture({ beatCuts: [0, 4] }),
    { ...fixture({ highlights }), durations: { v: 8, w: 5, audio: 10 } },
  ]) {
    const before = structuredClone(input);
    assert.ok('error' in compileSequenceEdit(input), JSON.stringify(input.plan));
    assert.deepEqual(input, before);
  }
});

test('highlights adjust source speed and rebase existing items, incoming effects and SRT', () => {
  const input = fixture({ highlights, effects: [{ kind: 'spotlight', ...span }] });
  const seq = success(input);
  assert.deepEqual(seq.tracks.video.map(c => [c.inSec, c.outSec]), [[3, 7], [1, 4]]);
  assert.equal(seq.tracks.video[1].muted, true);
  assert.equal(seq.tracks.audio[0].startSec, 2);
  assert.equal(seq.tracks.audio[0].inSec, 2);
  assert.equal(seq.tracks.overlay[0].startSec, 2);
  assert.equal(seq.effects?.[0].startSec, 2);
  assert.deepEqual(parseSrt(seq.captionOverride!), [{ start: 2, end: 3, text: 'Hi' }]);
});

test('beat cuts shorten clips to hit absolute beats, preserving the continuous music bed', () => {
  const input = fixture({ beatCuts: [3, 7] });
  input.seq.tracks.audio = [{ ...input.seq.tracks.audio[0], startSec: 0, inSec: 0, outSec: 10 }];
  const seq = success(input);
  assert.deepEqual(placeClips(seq, input.durations).map(c => c.end), [3, 7]);
  assert.equal(seq.tracks.audio[0].startSec, 0);
  assert.equal(seq.tracks.overlay[0].startSec, 4);
  assert.deepEqual(parseSrt(seq.captionOverride!), [{ start: 3.5, end: 5, text: 'Hi' }]);
});

test('reject incompatible transitions and sliced animated layers', () => {
  const input = fixture({ highlights });
  input.seq.tracks.video[1].transitionIn = { effect: 'fade', durationSec: 1 };
  assert.ok('error' in compileSequenceEdit({ ...input, endSec: 9 }));
  delete input.seq.tracks.video[1].transitionIn;
  input.seq.tracks.overlay[0] = { ...input.seq.tracks.overlay[0], startSec: 5, textAnimation: 'rise' };
  assert.ok('error' in compileSequenceEdit(input));
});
