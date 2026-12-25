import { motionSvg, type MotionScene } from '@/service/canvas/core/motion/scene';
import { renderFrames, type RenderInput, type RenderResult } from './frames';

/** CPU-only; the caller supplies a validated scene and optional screenshot. */
export async function renderMotion(input: RenderInput & { scene: MotionScene }): Promise<RenderResult> {
  return renderFrames(input, time => motionSvg(input.scene, time));
}
