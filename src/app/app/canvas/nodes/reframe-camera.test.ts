import assert from 'node:assert/strict';
import test from 'node:test';
import { cameraV1Schema } from '@/service/canvas/core/depth-reframe';
import { buildMesh, focalToFov, fovToFocal, makeCamera, preset, PRESETS } from './reframe-camera';
import { Vector3 } from 'three';

const gray = Uint8Array.of(0, 0, 255, 255, 0, 0, 255, 255);

test('original projects vertices back to source UV at every strength and aspect', () => {
  for (const [w, h] of [[4, 2], [2, 4]]) {
    for (const strength of [0, 0.5, 1]) {
      const mesh = buildMesh(gray, w, h, strength);
      const camera = makeCamera({ ...preset('Original'), strength }, w / h, 0);
      const uv = mesh.getAttribute('uv');
      let maxPixelError = 0;
      for (let i = 0; i < uv.count; i++) {
        const p = new Vector3().fromBufferAttribute(mesh.getAttribute('position'), i);
        assert.ok(p.z < 0);
        p.project(camera);
        maxPixelError = Math.max(maxPixelError, Math.abs((p.x / 2 + 0.5 - uv.getX(i)) * 4096),
          Math.abs((0.5 - p.y / 2 - uv.getY(i)) * 4096));
      }
      assert.ok(maxPixelError < 0.5);
    }
  }
});

test('truck moves near features farther left and no triangle spans a depth step', () => {
  const mesh = buildMesh(gray, 4, 2, 1);
  const camera = makeCamera({ ...preset('Original'), truck: 0.05, strength: 1 }, 2, 0);
  const shift = (i: number) => {
    const p = new Vector3().fromBufferAttribute(mesh.getAttribute('position'), i).project(camera);
    return (p.x + 1) / 2 - mesh.getAttribute('uv').getX(i);
  };
  assert.ok(shift(3) < shift(0) && shift(0) < 0);
  const index = mesh.getIndex()!;
  assert.equal(index.count, 12);
  for (let i = 0; i < index.count; i += 3) {
    assert.equal(new Set([0, 1, 2].map(k => gray[index.getX(i + k)])).size, 1);
  }
});

test('weak relief still cuts abrupt foreground edges', () => {
  assert.equal(buildMesh(gray, 4, 2, 0.1).getIndex()!.count, 12);
});

test('orbit keeps the selected off-center source point stationary', () => {
  const camera = makeCamera({ ...preset('Slight Left'), pivotU: 1, pivotV: 0, orbitY: 4 }, 2, 255);
  const mesh = buildMesh(gray, 4, 2, preset('Original').strength);
  const p = new Vector3().fromBufferAttribute(mesh.getAttribute('position'), 3).project(camera);
  assert.ok(Math.abs(p.x - 1) < 1e-5 && Math.abs(p.y - 1) < 1e-5);
});

test('seven independent presets round trip; invalid saved cameras are rejected', () => {
  assert.equal(new Set(PRESETS.map(name => JSON.stringify(preset(name)))).size, 7);
  for (const name of PRESETS) {
    const camera = preset(name);
    const restored = cameraV1Schema.parse(JSON.parse(JSON.stringify(camera)));
    assert.deepEqual(restored, camera);
    camera.roll = 3;
    assert.deepEqual(preset(name), restored);
    assert.ok(Math.abs(fovToFocal(focalToFov(camera.focalLength)) - camera.focalLength) < 1e-8);
  }
  for (const patch of [{ truck: Infinity }, { tilt: NaN }, { pivotU: -1 }, { version: 2 }, { focalLength: 0 }]) {
    assert.equal(cameraV1Schema.safeParse({ ...preset('Original'), ...patch }).success, false);
  }
});
