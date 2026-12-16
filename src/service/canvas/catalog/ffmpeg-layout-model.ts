import type { CanvasModelSpec } from '@/model/canvas-model';
import { videoOutput, videosPort } from './ports';
import { num, oneOf } from './tool-param-specs';

export const LAYOUT_MODEL: CanvasModelSpec = {
  id: 'ffmpeg:layout', provider: 'ffmpeg', providerModelId: 'layout', name: 'FFmpeg Layout', category: 'ffmpeg',
  inputs: [videosPort(4)], output: videoOutput(), presets: ['default'], defaultPresetId: 'default',
  available: true, basePriceUsd: 0, supportsAspectRatio: false,
  agentHint: 'Play videos simultaneously in edge order until the shortest ends. Two videos for side-by-side, stacked or pip (second inset); grid takes 2–4 in row order, empty cells black.',
  toolParams: [
    oneOf('ffmpegLayout', ['side-by-side', 'stacked', 'grid', 'pip'], 'default side-by-side'),
    oneOf('ffmpegAspect', ['16:9', '9:16', '1:1'], 'default 16:9'),
    oneOf('ffmpegLayoutFit', ['cover', 'contain'], 'center crop (default) or black padding'),
    oneOf('ffmpegLayoutAudio', ['first', 'mix', 'mute'], 'first (default, silent if absent), mix audible tracks or mute'),
    oneOf('ffmpegPipCorner', ['top-left', 'top-right', 'bottom-left', 'bottom-right'], 'default bottom-right'),
    num('ffmpegPipScale', 0.1, 0.5, 'inset fraction of frame, default 0.3'),
  ],
};

export function layoutSize(aspect: unknown) {
  if (aspect === '9:16') return { width: 720, height: 1280 };
  if (aspect === '1:1') return { width: 1080, height: 1080 };
  return { width: 1280, height: 720 };
}

// Validate pending connections, resolved URLs and worker snapshots against the same limits.
export function layoutIssue(params: Record<string, unknown>, count: number, complete = true): string | undefined {
  for (const field of LAYOUT_MODEL.toolParams ?? []) {
    const value = params[field.key];
    if (value === undefined) continue;
    if (field.kind === 'enum' && (typeof value !== 'string' || !field.values?.includes(value))) return `Invalid ${field.key}.`;
    if (field.kind === 'number' && (typeof value !== 'number' || !Number.isFinite(value) || value < field.min! || value > field.max!)) {
      return `${field.key} must be between ${field.min} and ${field.max}.`;
    }
  }
  const grid = params.ffmpegLayout === 'grid';
  if ((complete && count < 2) || count > (grid ? 4 : 2)) return `Layout requires ${grid ? '2–4' : 'exactly 2'} videos.`;
}
