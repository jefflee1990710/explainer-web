import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { resolveFfmpegBinary } from '@/service/ffmpeg/video-encoder';
import { motionSvg } from '../../core/motion/scene';
import { presetMotionScene } from './presets';
import { envelopeStarts } from './preset-audio';

const base = { width: 1280, height: 720, duration: 5, prompt: '', modelId: 'scro:animated-chart', params: {} };

test('linked audio decodes locally and moves cue starts across pauses', async t => {
  const pcm = Buffer.alloc(16000);
  for (const offset of [3200, 11200]) pcm.fill(32, offset, offset + 1600);
  const wav = execFileSync(resolveFfmpegBinary(), ['-v', 'error', '-f', 's16le', '-ar', '8000', '-ac', '1', '-i', 'pipe:0', '-f', 'wav', 'pipe:1'], { input: pcm });
  t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array(wav)));
  const scene = await presetMotionScene({ ...base, modelId: 'scro:kinetic-text', duration: 1, prompt: 'One two', audioUrl: 'https://test.blob.vercel-storage.com/audio.wav' });
  assert.deepEqual(scene?.elements.map(e => e.keyframes?.[0].time), [.2, .7]);
});

const chart = (motionStyle: string, motionData: string) => presetMotionScene({ ...base, params: { motionStyle, motionData } });

test('leaves freeform work and other tools to Gemini', async () => {
  assert.equal(await presetMotionScene(base), undefined);
  for (const modelId of ['scro:kinetic-text', 'scro:svg-animation']) {
    assert.equal(await presetMotionScene({ ...base, modelId, prompt: 'Design a cinematic intro' }), undefined);
  }
});

test('CSV signed bars share zero, preserve labels and use proportional lengths', async () => {
  const scene = (await chart('bar', 'label,value\n"A, B",-1.25\nC,2.5'))!;
  const bars = scene.elements.filter(e => e.type === 'line' && e.keyframes);
  assert.equal(bars.length, 2);
  assert.equal(bars[0].y, bars[1].y);
  assert.ok(Math.abs((bars[0].y2! - bars[0].y) * 2 - (bars[1].y - bars[1].y2!)) < 1e-6);
  assert.match(motionSvg(scene, 5), /A, B/);
  assert.notEqual(motionSvg(scene, 0), motionSvg(scene, 3));
});

test('line, pie and donut preserve all JSON values including a zero and a full circle', async () => {
  for (const style of ['line', 'pie', 'donut']) {
    const scene = (await chart(style, '[{"label":"A","value":0},{"label":"B","value":12.34}]'))!;
    assert.match(motionSvg(scene, 5), /12\.34/);
    assert.notEqual(motionSvg(scene, 0), motionSvg(scene, 5));
    if (style !== 'line') assert.equal(scene.elements.find(e => e.type === 'path')!.d!.match(/A/g)?.length, style === 'pie' ? 2 : 4);
  }
});

test('progress uses 100 as denominator; counter ends on the exact decimal', async () => {
  const progress = (await chart('progress', '{"Done":25}'))!;
  const [track, fill] = progress.elements.filter(e => e.type === 'line');
  assert.equal(fill.x2! - fill.x, (track.x2! - track.x) / 4);
  const counter = (await chart('counter', 'Sales,-2.55'))!;
  assert.match(motionSvg(counter, 5), /opacity="1"[^>]*>-2\.55<\/text>/);
});

test('bad or unrepresentable chart rows never become fabricated or partial charts', async () => {
  for (const data of ['A,', 'A,1\nB,nan', 'A,1,2', '[null]', 'A,Infinity', '{']) await assert.rejects(chart('bar', data));
  await assert.rejects(chart('pie', 'A,-2'));
  await assert.rejects(chart('donut', 'A,0'));
  await assert.rejects(chart('progress', 'Done,101'));
});

test('all typography presets apply custom font and colors, with deterministic fallback', async () => {
  for (const motionStyle of ['bounce', 'typewriter', 'fade', 'slide', 'pop', 'reveal']) {
    const input = { ...base, modelId: 'scro:kinetic-text', prompt: 'Animate “你好 World”', params: { motionStyle, motionFont: 'Inter', motionColors: '#abc, #123456' } };
    const scene = (await presetMotionScene(input))!;
    assert.deepEqual(scene, await presetMotionScene({ ...input, audioUrl: 'file:///invalid' }));
    assert.equal(scene.elements[0].fontFamily, 'Inter');
    assert.equal(scene.elements[0].fill, '#abc');
    assert.doesNotMatch(motionSvg(scene, 2), /Animate/);
    assert.notEqual(motionSvg(scene, 0), motionSvg(scene, 5));
  }
});

test('audio timing skips silence and falls back for an empty envelope', () => {
  assert.deepEqual(envelopeStarts([0, 0, 1, 1, 0, 0, 1, 1], 2), [0.04, 0.12]);
  assert.equal(envelopeStarts([0, 0], 2), undefined);
});
