// Both single-photo tools share source versioning and generation history.
export const DEPTH_ESTIMATION_MODEL_ID = 'scro:depth-estimation';
export const NORMAL_ESTIMATION_MODEL_ID = 'scro:normal-estimation';
export function isImageEstimation(id?: string) {
  return id === DEPTH_ESTIMATION_MODEL_ID || id === NORMAL_ESTIMATION_MODEL_ID;
}
