import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { resolveFfmpegBinary } from '@/service/ffmpeg/video-encoder';
import { parseMotionScene } from '@/service/canvas/core/motion/scene';
import { renderMotion } from './render';
import { renderFrames } from './frames';

test('real scene preserves the exact 4K canvas dimensions and background', async () => {
  const scene = parseMotionScene({ width: 4096, height: 2160, background: '#123456',
    elements: [{ type: 'circle', x: 10, y: 10, r: 5, fill: '#fff' }] });
  const { media } = await renderMotion({ scene, duration: 30, fps: 60, video: false, transparent: false, loop: false });
  const meta = await sharp(media).metadata();
  assert.deepEqual([meta.width, meta.height], [4096, 2160]);
  const pixel = await sharp(media).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer();
  assert.deepEqual([...pixel], [18, 52, 86, 255]);
});

const input = {
  scene: { width: 64, height: 32, background: 'transparent' },
  duration: 1, fps: 24, video: true, transparent: true, loop: false,
};
const svg = (time: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"><rect x="${time * 32}" width="16" height="32" fill="red"/></svg>`;
const rgba = (png: Buffer) => sharp(png).ensureAlpha().raw().toBuffer();

for (const transparent of [true, false]) {
  test(`decode ${transparent ? 'WebM alpha' : 'MP4 RGB'} and verify endpoint frames`, async () => {
    const result = await renderFrames({ ...input, transparent }, svg);
    assert.equal(result.contentType, transparent ? 'video/webm' : 'video/mp4');
    // FFmpeg's native VP9 decoder ignores the auxiliary alpha stream.
    const raw = execFileSync(resolveFfmpegBinary(), [
      '-v', 'error', ...(transparent ? ['-c:v', 'libvpx-vp9'] : []), '-i', 'pipe:0',
      '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1',
    ], { input: result.media });
    const stride = 64 * 32 * 4;
    assert.equal(raw.length, stride * 24);
    for (const [i, png] of [[0, result.first], [23, result.last]] as const) {
      for (const frame of [raw.subarray(i * stride), await rgba(png)]) {
        const red = i ? 40 : 8;
        const blank = i ? 8 : 40;
        assert.ok(frame[red * 4] > 230 && frame[red * 4 + 3] > 245);
        assert.ok(frame[blank * 4] < 15);
        assert.ok(Math.abs(frame[blank * 4 + 3] - (transparent ? 0 : 255)) < 10);
      }
    }
  });
}

test('static PNG contains the screenshot behind the SVG without stretching', async () => {
  const underlay = await sharp({ create: { width: 20, height: 20, channels: 3, background: 'blue' } }).png().toBuffer();
  const result = await renderFrames({ ...input, video: false, underlay }, svg);
  assert.equal(result.contentType, 'image/png');
  assert.equal(result.first, result.media);
  assert.equal(result.last, result.media);
  const raw = await rgba(result.media);
  assert.equal(raw[0], 255);
  assert.equal(raw[32 * 4 + 2], 255);
  assert.equal(raw[60 * 4 + 3], 0);
  const opaque = await renderFrames({ ...input, transparent: false, video: false, underlay }, svg);
  const flattened = await rgba(opaque.media);
  assert.equal(flattened[32 * 4 + 2], 255);
  assert.deepEqual([...flattened.subarray(240, 244)], [0, 0, 0, 255]);
});

test('loop omits duplicate endpoint; clean scratch directory after success, failure and timeout', async () => {
  const root = await mkdtemp(join(tmpdir(), 'motion-test-'));
  try {
    const times: number[] = [];
    await renderFrames({ ...input, loop: true }, t => { times.push(t); return svg(t); }, { root });
    assert.equal(times.length, 24);
    assert.equal(times.at(-1), 23 / 24);
    await assert.rejects(renderFrames(input, t => { if (t) throw Error('bad scene'); return svg(t); }, { root }), /bad scene/);
    // Use a long stream to exercise the active encoder's timeout and pipe backpressure.
    const large = { ...input, scene: { ...input.scene, width: 512, height: 512 }, duration: 30, fps: 60 };
    await assert.rejects(renderFrames(large, () => '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"/>',
      { root, timeoutMs: 100 }), /timed out/);
    assert.deepEqual(await readdir(root), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('reject unsupported sizes, frame rates and durations before rasterization', async () => {
  for (const patch of [{ fps: 25 }, { duration: NaN }, { duration: 31 }, { scene: { ...input.scene, width: 4097 } }]) {
    await assert.rejects(renderFrames({ ...input, ...patch }, svg), /Invalid motion/);
  }
});
