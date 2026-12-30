import assert from 'node:assert/strict';
import test from 'node:test';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import { estimateCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';
import { googleStudioImageUserUsd } from '@/service/google/studio-price';
import { openRouterVideoUserUsd } from '@/service/openrouter/media-price';
import {
  TALKING_HEAD_CLIP_MODEL_ID,
  estimateTalkingHeadClipSeconds,
  talkingHeadClipCostUsd,
  talkingHeadClipMaxSeconds,
  talkingHeadFirstFramePrompt,
  talkingHeadMotionPrompt,
  talkingHeadVideoModel,
} from './talking-head-clip';

test('Talking Head catalog node takes character, optional background, and transcript', () => {
  const spec = findCanvasModel(TALKING_HEAD_CLIP_MODEL_ID);
  assert.ok(spec);
  assert.equal(spec.name, 'Talking Head');
  assert.equal(spec.inputs.find((port) => port.id === 'startImage')?.required, true);
  assert.equal(spec.inputs.find((port) => port.id === 'image')?.required, false);
  assert.equal(spec.inputs.find((port) => port.id === 'prompt')?.required, true);
  assert.equal(spec.output.type, 'video');
  assert.equal(spec.supportsAspectRatio, true);
});

test('Walk and Talk first frame asks for a full-body shot with visible feet', () => {
  const prompt = talkingHeadFirstFramePrompt({ template: 'walk', hasBackground: true });
  assert.match(prompt, /full[- ]body/i);
  assert.match(prompt, /feet/i);
  assert.match(prompt, /Image 1/);
  assert.match(prompt, /Image 2/);
});

test('Static Presenter first frame stays a medium shot', () => {
  const prompt = talkingHeadFirstFramePrompt({ template: 'still', hasBackground: false });
  assert.match(prompt, /medium shot/i);
  assert.doesNotMatch(prompt, /Image 2/);
});

test('Talking Head motion prompt comes from the selected avatar template', () => {
  assert.match(talkingHeadMotionPrompt('walk'), /Walk slowly toward the camera/);
  assert.match(talkingHeadMotionPrompt('walk'), /reference audio/i);
  assert.match(talkingHeadMotionPrompt('walk'), /lip/i);
  assert.match(talkingHeadMotionPrompt(undefined), /talking-head|camera/i);
});

test('Walk and Talk uses HeyGen Video 1; other templates stay on Avatar 6', () => {
  assert.equal(talkingHeadVideoModel('walk'), 'heygen/heygen-video-1');
  assert.equal(talkingHeadVideoModel('still'), 'heygen/heygen-avatar-6');
  assert.equal(talkingHeadVideoModel('news'), 'heygen/heygen-avatar-6');
  assert.equal(talkingHeadVideoModel(undefined), 'heygen/heygen-avatar-6');
  assert.equal(talkingHeadClipMaxSeconds('walk'), 30);
  assert.equal(talkingHeadClipMaxSeconds('still'), 120);
});

test('Talking Head quote adds Nano Banana Pro, TTS, and Avatar 6', () => {
  const seconds = estimateTalkingHeadClipSeconds('一千蚊都唔使，三套功能性內衣拎返屋企！');
  assert.ok(seconds >= 5 && seconds <= 120);
  const expected = talkingHeadClipCostUsd({ durationSeconds: seconds, resolution: '1k', referenceImages: 2 });
  const spec = findCanvasModel(TALKING_HEAD_CLIP_MODEL_ID)!;
  assert.equal(estimateCanvasModelCostUsd(spec, { durationSeconds: seconds, resolution: '1k', referenceImages: 2 }), expected);
  const still = googleStudioImageUserUsd('gemini-3-pro-image', { resolution: '1k', referenceImages: 2 });
  const video = openRouterVideoUserUsd('heygen/heygen-avatar-6', { durationSeconds: seconds, resolution: '1080p' });
  assert.equal(expected, talkingHeadClipCostUsd({ durationSeconds: seconds, resolution: '1k', referenceImages: 2 }));
  assert.ok(expected > still + video);
});

test('Walk and Talk quote uses HeyGen Video 1 and caps at 30 seconds', () => {
  const walk = talkingHeadClipCostUsd({
    durationSeconds: 45, resolution: '1k', referenceImages: 2, template: 'walk',
  });
  const capped = talkingHeadClipCostUsd({
    durationSeconds: 30, resolution: '1k', referenceImages: 2, template: 'walk',
  });
  assert.equal(walk, capped);
  const video = openRouterVideoUserUsd('heygen/heygen-video-1', {
    durationSeconds: 30, resolution: '1080p', referenceImages: 1,
  });
  const still = googleStudioImageUserUsd('gemini-3-pro-image', { resolution: '1k', referenceImages: 2 });
  assert.ok(walk > still + video);
  const spec = findCanvasModel(TALKING_HEAD_CLIP_MODEL_ID)!;
  assert.equal(estimateCanvasModelCostUsd(spec, {
    durationSeconds: 45, resolution: '1k', referenceImages: 2, avatarTemplate: 'walk',
  }), walk);
});
