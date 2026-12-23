// Both single-photo tools share source versioning and generation history.
export const DEPTH_ESTIMATION_MODEL_ID = 'scro:depth-estimation';
export const NORMAL_ESTIMATION_MODEL_ID = 'scro:normal-estimation';
// Freeze the route so older MoGe and Marigold receipts keep their original poll URLs.
export const DEPTH_NORMAL_ENDPOINT = 'fal-ai/image-preprocessors/depth-anything/v2';
export function isImageEstimation(id?: string) {
  return id === DEPTH_ESTIMATION_MODEL_ID || id === NORMAL_ESTIMATION_MODEL_ID;
}
