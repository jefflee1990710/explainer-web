import type { CanvasModelSpec } from '@/model/canvas-model';

// Only visual prompt inputs can be rewritten. Editing tools and scripts stay untouched.
export function supportsVideoPromptMode(spec?: CanvasModelSpec): boolean {
  return spec?.category === 'video' && spec.output.type === 'video' &&
    spec.inputs.some(port => port.id === 'prompt');
}
