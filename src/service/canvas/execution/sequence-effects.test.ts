import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { canvasSequenceSchema, SEQUENCE_LIMITS } from '@/model/canvas-sequence';
import { resolveFfmpegBinary } from '@/service/ffmpeg/video-encoder';
import { previewEffects } from '../core/sequence/effects';
import { sequenceIssues } from '../core/sequence/checks';
import { buildSequenceFfmpegArgs } from './ffmpeg-sequence';

const fx = { kind: 'motion', id: 'fx', startSec: 0, endSec: 1 };
const edit = { aspectRatio: '16:9', resolution: '720p', fps: 24, tracks: { video: [{ id: 'clip', ref: 'v' }] } };
test('effects survive aspect versions, reject invalid geometry, duplicates and out-of-range timing', () => {
  const seq = canvasSequenceSchema.parse({ ...edit, effects: [fx], versions: [{ effects: [fx] }] });
  assert.deepEqual(seq.effects, [fx]);
  assert.deepEqual(seq.versions?.[0]?.effects, [fx]);
  for (const patch of [{ endSec: 0 }, { startSec: -1 }, { xPct: 101 }, { widthPct: 0 }, { zoomPct: 201 }, { kind: 'other' }]) {
    assert.equal(canvasSequenceSchema.safeParse({ effects: [{ ...fx, ...patch }] }).success, false);
  }
  assert.equal(canvasSequenceSchema.safeParse({ effects: [fx, fx] }).success, false);
  assert.equal(canvasSequenceSchema.safeParse({ effects: Array.from({ length: SEQUENCE_LIMITS.effects + 1 }, (_, i) => ({ ...fx, id: `${i}` })) }).success, false);
  assert.ok(sequenceIssues(seq, { v: 0.5 }).length);
  assert.throws(() => buildSequenceFfmpegArgs(seq, { sources: { v: { file: 'v', kind: 'video', durationSec: 0.5, hasAudio: false } }, textFiles: {} }, 'out'));
});

test('preview clamps regions to the frame and composes simultaneous punch and annotation', () => {
  const { effects } = canvasSequenceSchema.parse({ effects: [
    { ...fx, kind: 'blur', id: 'mask', xPct: 0, yPct: 100 }, { ...fx, zoomPct: 200 },
  ] });
  assert.deepEqual(previewEffects(effects, 0.5), {
    transform: 'translate(-50%, -50%) scale(2)',
    regions: [{ kind: 'blur', id: 'mask', left: '0%', top: '80%', width: '30%', height: '20%' }],
  });
  assert.deepEqual(previewEffects(effects, 1), { transform: undefined, regions: [] });
});

test('single local sequence render times all effects and keeps audio', t => {
  const dir = mkdtempSync(join(tmpdir(), 'seq-fx-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'in.mp4');
  const output = join(dir, 'out.mp4');
  const run = (...args: string[]) => execFileSync(resolveFfmpegBinary(), ['-loglevel', 'error', ...args], { timeout: 30000, maxBuffer: 32 << 20 });
  run('-f', 'lavfi', '-i', 'color=white:s=1280x720:r=24:d=1,drawbox=w=200:h=ih:c=black:t=fill,drawbox=x=636:w=8:h=ih:c=black:t=fill', '-f', 'lavfi', '-i', 'sine=duration=1', '-c:v', 'libx264', '-c:a', 'aac', file);
  const effects = ['motion', 'blur', 'callout', 'spotlight'].map((kind, i) => ({ kind, id: kind, startSec: i / 6, endSec: (i + 1) / 6, widthPct: 50, heightPct: 50, zoomPct: 200 }));
  const seq = canvasSequenceSchema.parse({ ...edit, effects });
  const args = buildSequenceFfmpegArgs(seq, { sources: { v: { file, kind: 'video', durationSec: 1, hasAudio: true } }, textFiles: {} }, output);
  assert.equal(args.filter(a => a === '-filter_complex').length, 1);
  run(...args);
  const frames = run('-i', output, '-map', '0:v', '-pix_fmt', 'gray', '-f', 'rawvideo', '-', '-map', '0:a', '-f', 'null', '-');
  assert.equal(frames.length, 24 * 1280 * 720);
  const pixel = (frame: number, x: number) => frames[(frame * 720 + 360) * 1280 + x]!;
  assert.ok(pixel(2, 50) > 220 && pixel(4, 50) < 30, 'punch');
  assert.ok(pixel(6, 640) > 100 && pixel(8, 640) < 30, 'blur');
  assert.ok(pixel(10, 321) < 245 && pixel(10, 321) > 180, 'yellow box');
  assert.ok(pixel(14, 250) < 130 && pixel(14, 400) > 220 && pixel(16, 250) > 220, 'spotlight');
});
