import type { CanvasModelSpec } from '@/model/canvas-model';
import { generatedTextOutput, videoPort } from './ports';
import { num } from './tool-param-specs';

export const SCENE_SETTINGS = [
  { key: 'ffmpegSceneThreshold', min: 0, max: 1, def: 0.3, step: 0.01, zh: '切鏡閾值', en: 'Cut threshold' },
  { key: 'ffmpegSceneMinSec', min: 0.05, max: 600, def: 0.5, step: 0.05, zh: '最短鏡頭（秒）', en: 'Min shot (s)' },
] as const;

export const SCENE_MODEL: CanvasModelSpec = {
  id: 'ffmpeg:scene-detect', provider: 'ffmpeg', providerModelId: 'scene-detect',
  name: 'FFmpeg Scene Detect', category: 'ffmpeg', inputs: [videoPort(true)], output: generatedTextOutput(),
  presets: ['detect'], defaultPresetId: 'detect', basePriceUsd: 0, supportsAspectRatio: false, available: true,
  agentHint: 'Detect hard cuts as comma-separated start-end seconds for Keep Ranges. Higher thresholds detect fewer cuts.',
  toolParams: SCENE_SETTINGS.map(s => num(s.key, s.min, s.max, `${s.en}, default ${s.def}`)),
};

// Shared by preflight and server dispatch before building the filter expression.
export function sceneIssues(params: Record<string, unknown>): string[] {
  return SCENE_SETTINGS.flatMap(({ key, min, max }) => {
    const n = params[key];
    return n === undefined || (typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max)
      ? [] : [`${key} must be a finite number between ${min} and ${max}.`];
  });
}
