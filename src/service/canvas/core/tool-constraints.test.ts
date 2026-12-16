import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasNode } from '@/model/canvas';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { nodeRestrictionIssues } from './model-restrictions';

function check(modelId: string, toolParams: Record<string, unknown> = {}, handles: string[] = [], prompt = '') {
  const node: CanvasNode = { id: 'n', type: 'model', position: { x: 0, y: 0 }, data: { modelId, toolParams, prompt } };
  const spec = STATIC_CANVAS_MODELS.find(s => s.id === modelId)!;
  assert.ok(spec);
  const edges = handles.map((targetHandle, i) => ({ id: `${i}`, source: `pending${i}`, sourceHandle: 'output', target: 'n', targetHandle }));
  return nodeRestrictionIssues(node, edges, spec, STATIC_CANVAS_MODELS);
}

test('sketch accepts only Canvas image uploads and counts pending references against the selected model', () => {
  const id = 'scro:sketch-to-image';
  const sketchUrl = 'https://abc.public.blob.vercel-storage.com/canvas/uploads/user_1/drawing.png';
  const params = { sketchUrl, imageModelId: 'google:gemini-2.5-flash-image' };
  assert.deepEqual(check(id, params), []);
  assert.match(check(id).join(' '), /sketchUrl/);
  for (const invalid of [42, sketchUrl.replace('.png', '.jpg'), sketchUrl.replace('abc.public', 'localhost@abc.public'), 'https://example.com/drawing.png']) {
    assert.match(check(id, { ...params, sketchUrl: invalid }).join(' '), /sketchUrl/);
  }
  assert.match(check(id, { ...params, referenceUrl: 'data:image/png;base64,x' }).join(' '), /referenceUrl/);
  assert.match(check(id, { ...params, styleId: 'bogus' }).join(' '), /styleId/);
  assert.match(check(id, { ...params, imageModelId: id }).join(' '), /imageModelId/);
  const withUpload = { ...params, referenceUrl: sketchUrl.replace('drawing.png', 'ref.webp'), styleId: 'auto' };
  assert.deepEqual(check(id, withUpload, ['refImages', 'prompt']), []);
  assert.match(check(id, withUpload, ['refImages', 'refImages']).join(' '), /at most 3/);
});

test('character needs a description or a pending image/outfit input', () => {
  assert.match(check('scro:character').join(' '), /description/);
  for (const handle of ['refImages', 'top', 'prompt']) assert.deepEqual(check('scro:character', {}, [handle]), []);
  assert.deepEqual(check('scro:character', {}, [], 'a friendly fox'), []);
});
test('overlay, crop and text expose conditional required inputs', () => {
  assert.match(check('ffmpeg:overlay', {}, ['video']).join(' '), /image.*overlayVideo/);
  assert.deepEqual(check('ffmpeg:overlay', {}, ['video', 'image']), []);
  assert.deepEqual(check('ffmpeg:overlay', {}, ['video', 'overlayVideo']), []);
  assert.match(check('ffmpeg:crop').join(' '), /ffmpegCropW.*ffmpegCropH/);
  assert.deepEqual(check('ffmpeg:crop', { ffmpegCropMode: 'letterbox' }), []);
  assert.deepEqual(check('ffmpeg:crop', { ffmpegCropW: 100, ffmpegCropH: 100 }), []);
  assert.match(check('ffmpeg:text', { ffmpegText: '  ' }).join(' '), /ffmpegText/);
  assert.deepEqual(check('ffmpeg:text', { ffmpegText: 'Hello' }), []);
});
test('range syntax and reversed trim are invalid without source duration', () => {
  assert.ok(check('ffmpeg:keep-ranges', { ffmpegRanges: '8-3' }).length);
  assert.deepEqual(check('ffmpeg:keep-ranges', { ffmpegRanges: '0-3, 8-12' }), []);
  assert.match(check('ffmpeg:trim-speed', { ffmpegStartSec: 8, ffmpegEndSec: 3 }).join(' '), /ffmpegEndSec/);
});
test('visual ranges and loop settings are checked before dispatch', () => {
  for (const id of ['ffmpeg:blur', 'ffmpeg:callout', 'ffmpeg:motion']) {
    assert.match(check(id, { ffmpegStartSec: 3, ffmpegEndSec: 2 }).join(' '), /ffmpegEndSec/);
  }
  assert.match(check('ffmpeg:blur', { ffmpegMove: true }).join(' '), /ffmpegEndSec/);
  assert.ok(check('ffmpeg:loop', { ffmpegLoopCount: 1.5 }).length);
  assert.ok(check('ffmpeg:loop', { ffmpegLoopMode: 'target', ffmpegLoopTargetSec: 601 }).length);
  assert.deepEqual(check('ffmpeg:loop', { ffmpegLoopMode: 'target', ffmpegLoopCount: 1.5 }), []);
});
test('TTS rejects malformed values rather than silently falling back', () => {
  for (const params of [{ language: 123 }, { characterId: {} }, { ttsVoiceId: false }, { ttsConversational: 'true' }, { ttsSpeed: -3 }]) {
    assert.ok(check('scro:tts', params).length, JSON.stringify(params));
  }
  assert.deepEqual(check('scro:tts', { language: 'yue', ttsSpeed: 1, ttsConversational: true }), []);
});
test('style transfer validates selection and mode without needing generated URLs', () => {
  assert.match(check('scro:style-transfer').join(' '), /imageModelId/);
  const imageModelId = 'openrouter:bytedance-seed/seedream-5-0-pro';
  assert.match(check('scro:style-transfer', { imageModelId, styleMode: 'prompt' }).join(' '), /stylePrompt/);
  assert.match(check('scro:style-transfer', { imageModelId, styleMode: 'reference' }).join(' '), /refImages/);
  assert.deepEqual(check('scro:style-transfer', { imageModelId, styleMode: 'reference' }, ['refImages']), []);
});
