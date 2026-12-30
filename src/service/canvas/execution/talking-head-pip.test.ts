import assert from 'node:assert/strict';
import test from 'node:test';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import { nodeRestrictionIssues } from '@/service/canvas/core/model-restrictions';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import type { CanvasNode } from '@/model/canvas';
import { buildCanvasFfmpegArgs } from '@/service/canvas/execution/ffmpeg-ops';

const MODEL = 'ffmpeg:talking-head-pip';

test('talking head pip node takes a main video and a talking head video', () => {
  const spec = findCanvasModel(MODEL);
  assert.ok(spec);
  assert.equal(spec.inputs.find((port) => port.id === 'video')?.required, true);
  assert.equal(spec.inputs.find((port) => port.id === 'overlayVideo')?.required, true);
  assert.equal(spec.output.type, 'video');
  assert.deepEqual(spec.presets, ['bottom-right', 'top-left', 'top-right', 'bottom-left']);
  assert.equal(spec.basePriceUsd, 0);
});

test('talking head pip requires both videos', () => {
  const spec = STATIC_CANVAS_MODELS.find((item) => item.id === MODEL)!;
  const node: CanvasNode = { id: 'n', type: 'model', position: { x: 0, y: 0 }, data: { modelId: MODEL } };
  const issues = (handles: string[]) => nodeRestrictionIssues(
    node,
    handles.map((targetHandle, i) => ({ id: `${i}`, source: `s${i}`, sourceHandle: 'output', target: 'n', targetHandle })),
    spec,
    STATIC_CANVAS_MODELS,
  );
  assert.match(issues(['video']).join(' '), /overlayVideo|talking head/i);
  assert.deepEqual(issues(['video', 'overlayVideo']), []);
});

test('talking head pip places a framed overlay and keeps talking-head audio', () => {
  const args = buildCanvasFfmpegArgs(
    MODEL,
    { toolParams: { ffmpegOverlayPosition: 'top-left', ffmpegPipFrame: 'circle' } },
    {
      videoFiles: ['main.mp4'],
      overlayVideoFile: 'talk.mp4',
      hasAudioByVideo: [true],
      overlayHasAudio: true,
      durationsSec: [8],
      overlayDurationSec: 5,
      targetWidth: 1080,
      targetHeight: 1920,
    },
    'out.mp4',
  ).join(' ');
  assert.match(args, /-stream_loop -1/);
  assert.match(args, /overlay=24:24/);
  assert.match(args, /geq=/);
  assert.match(args, /-map 1:a/);
  assert.match(args, /-t 5/);
});

test('talking head pip rounded and bottom-right frames stay selectable', () => {
  const args = buildCanvasFfmpegArgs(
    MODEL,
    { toolParams: { ffmpegOverlayPosition: 'bottom-right', ffmpegPipFrame: 'rounded' } },
    {
      videoFiles: ['main.mp4'],
      overlayVideoFile: 'talk.mp4',
      hasAudioByVideo: [false],
      overlayHasAudio: true,
      overlayDurationSec: 4,
      targetWidth: 1080,
      targetHeight: 1920,
    },
    'out.mp4',
  ).join(' ');
  assert.match(args, /overlay=main_w-overlay_w-24:main_h-overlay_h-24/);
  assert.match(args, /geq=/);
});
