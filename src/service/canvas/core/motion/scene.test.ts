import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { motionSvg, parseMotionScene } from './scene';

const circle = { id: 'dot', type: 'circle', r: 10, x: 20, y: 40 };
const parse = (...elements: unknown[]) => parseMotionScene({ elements });

test('defaults, all primitives, local coordinates and deterministic escaped XML', () => {
  const scene = parseMotionScene({ width: 4096, height: 1, background: '#abc', elements: [
    circle, { type: 'ellipse', rx: 10, ry: 4 }, { type: 'rect', width: 30, height: 60 },
    { type: 'line', x: 20, y: 10, x2: 40, y2: 40 }, { type: 'polygon', points: '0,0 10,0 5,4' },
    { type: 'text', text: `繁體中文 </text><script>"'&` }, { type: 'path', d: 'M0 0L1 1' },
  ] });
  const svg = motionSvg(scene, 0);
  assert.equal(svg, motionSvg(scene, 0));
  assert.match(svg, /viewBox="0 0 4096 1"/);
  assert.match(svg, /fill="#abc"/);
  for (const el of scene.elements) assert.ok(svg.includes(`<${el.type} `));
  assert.match(svg, /x2="20" y2="30"/);
  assert.match(svg, /繁體中文 &lt;\/text&gt;&lt;script&gt;&quot;&apos;&amp;/);
  assert.doesNotMatch(svg, /<script/);
  assert.equal(parse().background, 'transparent');
});

test('sparse absolute tracks, destination easing, time-zero override and final hold', () => {
  const scene = parse({ ...circle, keyframes: [
    { time: 0, opacity: 0 }, { time: 1, y: 50 },
    { time: 2, x: 100, rotation: 80, scale: 3, opacity: 1, easing: 'ease-in' },
  ] });
  assert.match(motionSvg(scene, 1), /translate\(40 50\) rotate\(20\) scale\(1.5\)/);
  assert.match(motionSvg(scene, 1), /opacity="0.25"/);
  assert.match(motionSvg(scene, 30), /translate\(100 50\) rotate\(80\) scale\(3\)/);
  for (const [easing, x] of [['linear', 60], ['ease-out', 80], ['ease-in-out', 60], ['bounce', 81.25]]) {
    const sample = parse({ ...circle, keyframes: [{ time: 2, x: 100, easing }] });
    assert.ok(motionSvg(sample, 1).includes(`translate(${x} 40)`));
  }
});

test('progress draws a continuous stroke in the server rasterizer too', async () => {
  const scene = parseMotionScene({ width: 20, height: 2, elements: [{ type: 'path', d: 'M0 1h20', stroke: '#fff', strokeWidth: 2,
    keyframes: [{ time: 0, progress: 0 }, { time: 2, progress: 1 }] }] });
  for (const time of [0, 1, 2]) {
    const alpha = await sharp(Buffer.from(motionSvg(scene, time))).extractChannel('alpha').raw().toBuffer();
    assert.deepEqual([...alpha.subarray(0, 20)], Array.from({ length: 20 }, (_, i) => i < time * 10 ? 255 : 0));
  }
});

test('relative curves, smooth controls, arcs and closed paths have finite lengths', () => {
  const scene = parse({ type: 'path', d: 'M0,0 c1 1 2 2 3 3s1 1 2 2q1 1 2 2t2 2a5 6 45 0 1 5 5v2z', keyframes: [{ time: 0, progress: 0.5 }] });
  assert.match(motionSvg(scene, 0), /stroke-dasharray="[1-9][0-9.]*[ "]/);
});

test('rejects unsafe markup, invalid geometry, out-of-range values and duplicate identities', () => {
  for (const raw of [null, [], { width: 0 }, { height: 4097 }, { width: 1.5 }, { background: 'url(x)' },
    { elements: [circle, circle] }, { elements: Array(1000).fill(circle) }]) assert.throws(() => parseMotionScene(raw));
  for (const patch of [{ type: 'script' }, { onclick: 'foo' }, { id: '"/>' }, { x: Infinity }, { y: NaN }, { r: -2 },
    { fontFamily: 'url(x)' }, { fill: 'url(http://example.com)' }, { stroke: 'red" onload="x' }, { text: '\u0000' },
    { type: 'polygon', points: '0 0 2 2 3' }, { keyframes: [{ time: 31 }] }, { keyframes: [{ time: -1 }] },
    { keyframes: [{ time: 1 }, { time: 1 }] }, { keyframes: [{ time: 0, opacity: 2 }] }]) {
    assert.throws(() => parse({ ...circle, ...patch }));
  }
  for (const d of ['M0 0"/>', 'L1 2', 'M1', 'M0 0L', 'M0 0A3 4 0 2 0 5 6', 'M0 0,,5 6', 'M1e999 0', 'M0 0z1 2']) {
    assert.throws(() => parse({ type: 'path', d }));
  }
  const scene = parse(circle);
  assert.throws(() => motionSvg(scene, NaN));
  scene.elements[0].fill = '" onload="alert(1)';
  assert.throws(() => motionSvg(scene, 0));
});
