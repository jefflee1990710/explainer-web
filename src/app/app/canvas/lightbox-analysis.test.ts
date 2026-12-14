import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioScan, isBlack, palette, readLimited, timecode } from './lightbox-analysis';

test('palette ranks visible groups and black samples require dark pixels', () => {
  const pixels = new Uint8ClampedArray([255,0,0,255, 253,0,0,255, 0,255,0,255, 0,0,0,0]);
  assert.deepEqual(palette(pixels), ['#fe0000', '#00ff00']);
  assert.equal(isBlack(pixels), false);
  assert.equal(isBlack(new Uint8ClampedArray([10,10,10,255])), true);
});

test('audio uses all channels, merges silence across chunks and locates negative peaks', () => {
  const scan = new AudioScan();
  scan.add([new Float32Array(40)], 100, 0);
  const right = new Float32Array(40);
  right.fill(.5, 20);
  right[25] = -1;
  scan.add([new Float32Array(40), right], 100, .4);
  const findings = scan.finish();
  assert.deepEqual(findings.map(f => f.label), ['Silence', 'Clipping risk', 'Peak 0.0 dBFS']);
  assert.equal(findings[0].end, .6);
  assert.equal(findings[2].start, .65);
  assert.equal(timecode(59.9999), '01:00.000');
});

test('short pauses and moderate samples do not trigger warnings', () => {
  const scan = new AudioScan();
  scan.add([Float32Array.of(0, 0, .5)], 10, 0);
  assert.deepEqual(scan.finish(), [{label:'Peak -6.0 dBFS', start:.2}]);
});

test('limits declared and streamed bytes and respects cancellation', async () => {
  const signal = new AbortController().signal;
  await assert.rejects(readLimited(new Response('a', {headers:{'content-length':'6'}}), 4, signal), /large/);
  await assert.rejects(readLimited(new Response('12345'), 4, signal), /large/);
  await assert.rejects(readLimited(new Response('123'), 4, AbortSignal.abort()), {name:'AbortError'});
  assert.equal((await readLimited(new Response('1234'), 4, signal)).size, 4);
});
