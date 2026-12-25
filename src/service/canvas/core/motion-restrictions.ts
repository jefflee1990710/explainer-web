import type { CanvasNode } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { reelSettings } from './motion/reel';
import { parseMotionScene } from './motion/scene';
import { SETTINGS_HANDLE } from './settings/types';

// Validate saved graphs as well as interactive changes; pending wires count during planning.
export function motionRestrictionIssues(node: CanvasNode, spec: CanvasModelSpec, handles: string[], complete: boolean) {
  const errors: string[] = [];
  const { prompt, durationSeconds, toolParams: params = {} } = node.data;
  if (handles.some(handle => handle !== SETTINGS_HANDLE && !spec.inputs.some(port => port.id === handle))) {
    errors.push(`${spec.name} does not support this input. Use ${spec.inputs.map(port => port.id).join('/')}.`);
  }
  if (complete) {
    for (const port of spec.inputs) {
      if (!port.required || handles.includes(port.id) || (port.id === 'prompt' && prompt?.trim())) continue;
      errors.push(port.id === 'prompt' ? 'Enter or connect a prompt.' : `Connect ${port.id}.`);
    }
  }
  try { reelSettings(params, spec.id === 'scro:hyperframes'); }
  catch (error) { errors.push((error as Error).message); }
  // Never let tool parameters override the top-level duration used for the quote.
  if (params.durationPreset !== undefined) errors.push('Use durationSeconds instead of durationPreset.');
  if (durationSeconds !== undefined && (!spec.supportsDuration || !Number.isInteger(durationSeconds))) {
    errors.push(spec.supportsDuration ? 'Use whole seconds for duration.' : 'Still images do not accept durationSeconds.');
  }
  if (params.motionFps !== undefined && ![24, 30, 60].some(fps => params.motionFps === fps)) errors.push('motionFps must be 24, 30 or 60.');
  // Reuse the renderer's exact background syntax and bounded scene schema.
  if (params.motionBackground !== undefined) {
    try { parseMotionScene({ background: params.motionBackground }); }
    catch { errors.push('motionBackground must be transparent or a hex color.'); }
  }
  for (const key of ['motionLocal', 'motionLoop']) {
    if (params[key] !== undefined && typeof params[key] !== 'boolean') errors.push(`${key} must be boolean.`);
  }
  for (const key of ['motionStyle', 'motionColors', 'motionFont', 'motionData', 'motionEdit']) {
    if (params[key] !== undefined && typeof params[key] !== 'string') errors.push(`${key} must be a string.`);
  }
  if (params.motionScene !== undefined) {
    try { parseMotionScene(params.motionScene); }
    catch { errors.push('motionScene must be a valid motion scene object.'); }
  }
  return errors;
}
