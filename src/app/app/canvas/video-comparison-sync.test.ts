import test from 'node:test';
import assert from 'node:assert/strict';
import { syncVideos, type ComparisonState } from './video-comparison-sync';

class Clip extends EventTarget {
  controls = true;
  muted = false;
  currentTime = 0;
  paused = true;
  seeking = false;
  error = null;
  constructor(public duration: number) { super(); }
  get ended() { return this.currentTime === this.duration; }
  async play() { this.paused = false; }
  pause() { this.paused = true; }
}

function pair(a: number, b: number) {
  const left = new Clip(a), right = new Clip(b);
  let state!: ComparisonState;
  const controls = syncVideos(left, right, value => { state = value; });
  return { left, right, controls, read: () => state };
}

for (const [a,b] of [[4,8],[8,4]]) test(`syncs ${a}s and ${b}s to the shorter duration and replays`, () => {
  const { left, right, controls, read } = pair(a,b);
  assert.equal(read().duration, 4);
  controls.seek(9);
  assert.deepEqual([left.currentTime, right.currentTime], [4,4]);
  controls.toggle();
  assert.deepEqual([left.currentTime, right.currentTime, left.paused, right.paused], [0,0,false,false]);
  controls.seek(2);
  assert.deepEqual([left.currentTime, right.currentTime], [2,2]);
  const shorter = a < b ? left : right;
  shorter.currentTime = 4;
  shorter.pause();
  shorter.dispatchEvent(new Event('ended'));
  assert.deepEqual([left.currentTime, right.currentTime, left.paused, right.paused], [4,4,true,true]);
  assert.equal(read().playing, false);
});

test('waits for metadata, corrects drift, syncs review seeks and detaches', () => {
  const { left, right, controls, read } = pair(NaN,6);
  controls.toggle();
  assert.equal(read().playing, false);
  left.duration = 5;
  left.dispatchEvent(new Event('loadedmetadata'));
  controls.toggle();
  left.currentTime = 2;
  left.dispatchEvent(new Event('timeupdate'));
  assert.equal(right.currentTime,2);
  controls.toggle();
  assert.ok(left.paused && right.paused);
  left.currentTime = 3;
  left.dispatchEvent(new Event('seeked'));
  assert.equal(right.currentTime,3);
  assert.ok(right.muted && !left.controls && !right.controls);
  controls.dispose();
  assert.ok(!right.muted && left.controls && right.controls);
  left.currentTime = 1;
  left.dispatchEvent(new Event('timeupdate'));
  assert.equal(right.currentTime,3);
});

test('play rejection pauses both players', async () => {
  const { left, right, controls, read } = pair(5,6);
  right.play = async () => { throw new Error('blocked'); };
  controls.toggle();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(read().failed && left.paused && right.paused);
});
