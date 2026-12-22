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
