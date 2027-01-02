// Deterministic tool settings; wired inputs may still be waiting for generated media.
import type { CanvasEdge, CanvasNode } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { styleIdSchema } from '@/model/style-id';
import { sceneIssues } from '../catalog/ffmpeg-scene-model';
import { isImageEstimation, NORMAL_ESTIMATION_MODEL_ID } from './image-estimation';
import { DEPTH_REFRAME_MODEL_ID, reframeModels } from './depth-reframe';
import { parseKeepRanges } from './edit-ranges';
import { CHARACTER_OUTFIT_PORTS } from './character-node';
import { SKETCH_TO_IMAGE_MODEL_ID, sketchSettings } from './sketch-to-image';
import { styleTransferImageModels, supportsStyleReference } from './style-transfer';

export function ttsParameterIssues(params: Record<string, unknown>): string[] {
  const errors: string[] = [];
  for (const key of ['characterId', 'ttsVoiceId', 'voicePreset', 'language']) {
    if (params[key] !== undefined && typeof params[key] !== 'string') errors.push(`toolParams.${key} must be a string.`);
  }
  if (params.language !== undefined && !['yue', 'zh', 'en', 'ja', 'ko'].includes(String(params.language))) errors.push('language must be yue, zh, en, ja or ko.');
  if (params.ttsTimings !== undefined && typeof params.ttsTimings !== 'boolean') errors.push('ttsTimings must be boolean.');
  if (params.ttsConversational !== undefined && typeof params.ttsConversational !== 'boolean') errors.push('ttsConversational must be boolean.');
  if (params.ttsSpeed !== undefined && (typeof params.ttsSpeed !== 'number' || !Number.isFinite(params.ttsSpeed) || params.ttsSpeed < 0.5 || params.ttsSpeed > 2)) errors.push('ttsSpeed must be a finite number between 0.5 and 2.');
  if (params.voiceSource !== undefined && !['default', 'character', 'clone'].includes(String(params.voiceSource))) errors.push('voiceSource must be default, character or clone.');
  return errors;
}

export function toolConstraintIssues(node: CanvasNode, edges: readonly CanvasEdge[], catalog?: readonly CanvasModelSpec[], complete = true): string[] {
  const id = node.data.modelId;
  const p = node.data.toolParams ?? {};
  const handles = edges.filter(e => e.target === node.id).map(e => e.targetHandle);
  const errors: string[] = [];
  if (id === NORMAL_ESTIMATION_MODEL_ID && (handles.length > 1 || handles.some(h => h !== 'originalImage') || node.data.prompt?.trim() || node.data.negativePrompt?.trim())) {
    errors.push('Normal Estimation accepts only one originalImage and no prompt.');
  }
  if (complete && (isImageEstimation(id) || id === DEPTH_REFRAME_MODEL_ID)) {
    if (!handles.includes('originalImage')) errors.push('Connect originalImage.');
    if (id === DEPTH_REFRAME_MODEL_ID && !handles.includes('depthMap')) errors.push('Connect depthMap.');
  }
  if (id === 'ffmpeg:scene-detect') errors.push(...sceneIssues(p));
  if (id === 'scro:tts' || id === 'scro:talking-head-clip') errors.push(...ttsParameterIssues(p));
  if (complete && id === 'scro:scene-cutaway' && !node.data.prompt?.trim() && !handles.some(h => h === 'prompt' || h === 'refImages')) {
    errors.push('45° Scene Cutaway needs a scene description or a reference image.');
  }
  if (complete && id === 'scro:character' && !node.data.prompt?.trim() && !handles.some(h => ['prompt', 'refImages', ...CHARACTER_OUTFIT_PORTS.map(p => p.id)].includes(h))) errors.push('Character needs a description or a reference/outfit image.');
  if (complete && id === 'ffmpeg:overlay' && !handles.some(h => h === 'image' || h === 'overlayVideo')) errors.push('Overlay requires image or overlayVideo in addition to its base video.');
  if (complete && id === 'ffmpeg:talking-head-pip' && !handles.includes('overlayVideo')) errors.push('Talking Head Overlay requires overlayVideo.');
  if (complete && id === 'ffmpeg:crop' && (p.ffmpegCropMode ?? node.data.presetId ?? 'custom') !== 'letterbox' && !(typeof p.ffmpegCropW === 'number' && p.ffmpegCropW >= 2 && typeof p.ffmpegCropH === 'number' && p.ffmpegCropH >= 2)) errors.push('Custom crop requires ffmpegCropW and ffmpegCropH of at least 2.');
  if (complete && id === 'ffmpeg:text' && !(typeof p.ffmpegText === 'string' && p.ffmpegText.trim())) errors.push('ffmpegText must contain non-empty text.');
  if (id === 'ffmpeg:keep-ranges' && (complete || p.ffmpegRanges !== undefined)) {
    try { parseKeepRanges(typeof p.ffmpegRanges === 'string' ? p.ffmpegRanges : '', Infinity); }
    catch (error) { errors.push(`ffmpegRanges: ${error instanceof Error ? error.message : 'Invalid ranges'}`); }
  }
  if (id === 'ffmpeg:loop') {
    const mode = p.ffmpegLoopMode ?? 'repeat';
    const count = p.ffmpegLoopCount ?? 2;
    const target = p.ffmpegLoopTargetSec ?? 10;
    if (mode === 'repeat' && !(typeof count === 'number' && Number.isInteger(count) && count >= 1 && count <= 20)) errors.push('ffmpegLoopCount must be an integer from 1 to 20.');
    if (mode === 'target' && !(typeof target === 'number' && target >= 0.1 && target <= 600)) errors.push('ffmpegLoopTargetSec must be between 0.1 and 600.');
    if (!['repeat', 'target', 'boomerang'].includes(String(mode))) errors.push('Unknown ffmpegLoopMode.');
  }
  const region = id === 'ffmpeg:blur' || id === 'ffmpeg:callout';
  if (region || id === 'ffmpeg:motion' || id === 'ffmpeg:trim-speed' || id === 'ffmpeg:audio-trim') {
    const start = typeof p.ffmpegStartSec === 'number' ? p.ffmpegStartSec : 0;
    const end = typeof p.ffmpegEndSec === 'number' ? p.ffmpegEndSec : 0;
    if (complete && region && p.ffmpegMove === true && !end) errors.push('Set ffmpegEndSec for a moving region.');
    if (end > 0 && end <= start) errors.push('ffmpegEndSec must be greater than ffmpegStartSec (or 0 for source end).');
  }
  if (id === DEPTH_REFRAME_MODEL_ID && catalog && (complete || p.imageModelId !== undefined)) {
    const wires = handles.filter(h => h === 'refImages').length;
    if (!reframeModels(catalog, wires).some(m => m.id === p.imageModelId)) errors.push('Select an image model supporting all references including view and original.');
  }
  if (id === SKETCH_TO_IMAGE_MODEL_ID) {
    const wires = handles.filter(handle => handle === 'refImages').length;
    errors.push(...Object.values(sketchSettings(node, wires, catalog, complete).errors));
  }
  if (id === 'scro:style-transfer' && complete) {
    const selected = catalog && styleTransferImageModels(catalog).find(s => s.id === p.imageModelId);
    if (!p.imageModelId || (catalog && !selected)) errors.push('請選擇可使用參考圖的圖片模型（imageModelId）。');
    if (p.styleMode === 'prompt' && !(typeof p.stylePrompt === 'string' && p.stylePrompt.trim())) errors.push('stylePrompt is required in prompt mode.');
    if (p.styleMode === 'preset' && p.styleId !== 'auto' && !styleIdSchema.safeParse(p.styleId).success) errors.push('Choose a valid styleId for preset mode.');
    if (p.styleMode === 'reference') {
      if (!handles.includes('refImages')) errors.push('Reference style requires a refImages connection.');
      if (selected && !supportsStyleReference(selected)) errors.push('Reference style requires imageModelId supporting at least two reference images.');
    }
    if (p.styleMode !== undefined && !['prompt', 'preset', 'reference'].includes(String(p.styleMode))) errors.push('styleMode must be prompt, preset or reference.');
  }
  return errors;
}
