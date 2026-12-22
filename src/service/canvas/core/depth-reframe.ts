import { z } from 'zod';

// Degrees, millimetres, and scene units. Distance is the single Dolly control.
export const CAMERA_LIMITS = {
  truck: [-0.15, 0.15], pedestal: [-0.15, 0.15], distance: [0.8, 1.2],
  orbitX: [-15, 15], orbitY: [-15, 15], pan: [-12, 12], tilt: [-12, 12], roll: [-15, 15],
  focalLength: [20, 70], strength: [0, 1], amplitude: [0, 1], pivotU: [0, 1], pivotV: [0, 1],
} as const;

const bounded = ([min, max]: readonly [number, number]) => z.number().finite().min(min).max(max);
export const cameraV1Schema = z.strictObject({
  version: z.literal(1),
  truck: bounded(CAMERA_LIMITS.truck), pedestal: bounded(CAMERA_LIMITS.pedestal),
  distance: bounded(CAMERA_LIMITS.distance), orbitX: bounded(CAMERA_LIMITS.orbitX),
  orbitY: bounded(CAMERA_LIMITS.orbitY), pan: bounded(CAMERA_LIMITS.pan),
  tilt: bounded(CAMERA_LIMITS.tilt), roll: bounded(CAMERA_LIMITS.roll),
  focalLength: bounded(CAMERA_LIMITS.focalLength), strength: bounded(CAMERA_LIMITS.strength),
  amplitude: bounded(CAMERA_LIMITS.amplitude), pivotU: bounded(CAMERA_LIMITS.pivotU),
  pivotV: bounded(CAMERA_LIMITS.pivotV),
});
export type CameraV1 = z.infer<typeof cameraV1Schema>;

export const DEPTH_ESTIMATION_MODEL_ID = 'scro:depth-estimation';
export const DEPTH_REFRAME_MODEL_ID = 'scro:depth-reframe';

// Versions identify actual server-resolved outputs, not reusable graph node IDs.
export type DepthSource = {
  width: number;
  height: number;
  version: string;
  derivedFrom?: string;
};

export function validateDepthPair(original: DepthSource, map: DepthSource): string | null {
  if (!original.version.trim() || !map.version.trim()) return 'Missing image version.';
  if (!Number.isSafeInteger(original.width) || original.width <= 0 ||
      !Number.isSafeInteger(original.height) || original.height <= 0 ||
      original.width !== map.width || original.height !== map.height) {
    return 'Depth map dimensions must match the original image.';
  }
  // External maps have no provenance; the user is responsible for alignment.
  if (map.derivedFrom !== undefined && map.derivedFrom !== original.version) {
    return 'Depth map belongs to a different original image version.';
  }
  return null;
}
