import { BufferAttribute, BufferGeometry, MathUtils, PerspectiveCamera, Vector3 } from 'three';
import type { CameraV1 } from '@/service/canvas/core/depth-reframe';

const BASE_FOCAL = 35;
const SENSOR_HEIGHT = 24;
const { degToRad, radToDeg } = MathUtils;
export const focalToFov = (mm: number) => radToDeg(2 * Math.atan(SENSOR_HEIGHT / (2 * mm)));
export const fovToFocal = (degrees: number) => SENSOR_HEIGHT / (2 * Math.tan(degToRad(degrees / 2)));

const presets = {
  Original: {}, 'Slight Left': { orbitX: -6 }, 'Slight Right': { orbitX: 6 },
  'High Angle': { orbitY: 7 }, 'Low Angle': { orbitY: -7 },
  'Close Up': { distance: 0.87 }, 'Wide Shot': { distance: 1.12 },
} satisfies Record<string, Partial<CameraV1>>;
export type Preset = keyof typeof presets;
export const PRESETS = Object.keys(presets) as Preset[];
export function preset(name: Preset): CameraV1 {
  return {
    version: 1, truck: 0, pedestal: 0, distance: 1, orbitX: 0, orbitY: 0,
    pan: 0, tilt: 0, roll: 0, focalLength: BASE_FOCAL, strength: 0.7,
    amplitude: 1, pivotU: 0.5, pivotV: 0.5, ...presets[name],
  };
}

// Bitmap UV starts at top left. Always unproject through the original lens.
function unproject(out: Vector3, u: number, v: number, aspect: number, gray: number, strength: number) {
  const depth = 1 + (0.5 - gray / 255) * 0.7 * strength;
  const height = depth * SENSOR_HEIGHT / BASE_FOCAL;
  return out.set((u - 0.5) * height * aspect, (0.5 - v) * height, -depth);
}

export function makeCamera(c: CameraV1, aspect: number, pivotGray: number) {
  const camera = new PerspectiveCamera(focalToFov(c.focalLength), aspect, 0.01, 10);
  const pivot = unproject(new Vector3(), c.pivotU, c.pivotV, aspect, pivotGray, c.strength);
  const angle = (degrees: number) => degToRad(degrees * c.amplitude);
  camera.rotation.set(-angle(c.orbitY), angle(c.orbitX), 0, 'YXZ');
  // Rotate position and basis together to keep even off-axis pivots fixed.
  camera.position.set(c.truck, c.pedestal, c.distance - 1).multiplyScalar(c.amplitude)
    .sub(pivot).applyQuaternion(camera.quaternion).add(pivot);
  camera.rotateY(-angle(c.pan));
  camera.rotateX(angle(c.tilt));
  camera.rotateZ(angle(c.roll));
  camera.updateMatrixWorld();
  return camera;
}

export function buildMesh(gray: Uint8Array, w: number, h: number, strength: number, aspect = w / h) {
  if (w < 2 || h < 2 || gray.length !== w * h) throw new Error('Invalid depth grid');
  const positions = new Float32Array(gray.length * 3);
  const uv = new Float32Array(gray.length * 2);
  const indices = new Uint32Array((w - 1) * (h - 1) * 6);
  let count = 0;
  const point = new Vector3();
  function face(a: number, b: number, c: number) {
    const range = Math.max(gray[a], gray[b], gray[c]) - Math.min(gray[a], gray[b], gray[c]);
    if (strength > 0 && range > 40) return;
    indices[count++] = a;
    indices[count++] = b;
    indices[count++] = c;
  }
  for (let i = 0; i < gray.length; i++) {
    const x = i % w, y = Math.floor(i / w);
    const u = x / (w - 1), v = y / (h - 1);
    uv.set([u, v], 2 * i);
    unproject(point, u, v, aspect, gray[i], strength).toArray(positions, i * 3);
    if (x < w - 1 && y < h - 1) {
      face(i, i + w, i + 1);
      face(i + 1, i + w, i + w + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setIndex(new BufferAttribute(indices.subarray(0, count), 1));
  return geometry;
}
