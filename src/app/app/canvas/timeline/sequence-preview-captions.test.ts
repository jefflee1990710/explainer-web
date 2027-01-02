import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { canvasSequenceSchema } from '@/model/canvas-sequence';
import { cuesToSrt } from '@/service/canvas/core/captions';
import { SequencePreviewCaptions } from './sequence-preview-captions';

const timed = [{ start: 0, end: 1, text: '你好', words: [
  { from: 0, to: 1, start: 0, end: 0.2 }, { from: 1, to: 2, start: 0.8, end: 1 },
] }];
function preview(mode: string, time: number, text = cuesToSrt(timed)) {
  const settings = canvasSequenceSchema.parse({ tracks: { captions: { mode, activeColor: '#123456' } } }).tracks.captions;
  return renderToStaticMarkup(createElement(SequencePreviewCaptions, { text, timed, settings, time, totalSec: 1 }));
}

test('active word uses original pauses and estimates edited or pasted text', () => {
  assert.match(preview('active-word', 0.1), /color:#123456">你<\/span>好/);
  assert.doesNotMatch(preview('active-word', 0.4), /#123456/);
  assert.match(preview('active-word', 0.4, '早安'), /color:#123456">早<\/span>安/);
  assert.doesNotMatch(preview('active-word', 0.4, '字'.repeat(1025)), /#123456/);
});

test('karaoke holds completed words during silence and sweeps the next word', () => {
  assert.match(preview('karaoke', 0.4), /color:#123456">你<\/span>好/);
  assert.match(preview('karaoke', 0.9), /linear-gradient.*#123456 50%/);
  assert.doesNotMatch(preview('static', 0.1), /#123456/);
  assert.equal(preview('karaoke', 1), '');
});

test('art looks bring their own font and outer outline, and a chosen font overrides it', () => {
  const render = (captions: object) => renderToStaticMarkup(createElement(SequencePreviewCaptions, {
    text: '你好', time: 0, totalSec: 1, settings: canvasSequenceSchema.parse({ tracks: { captions } }).tracks.captions,
  }));
  assert.match(render({ look: 'candy' }), /Scro Round.*aria-hidden/);
  assert.match(render({ look: 'candy', font: 'pixel' }), /Scro Pixel/);
  assert.doesNotMatch(render({ look: 'clean' }), /Scro|aria-hidden/);
  // 60px line box on a 1080px-wide frame, as in the render.
  assert.match(render({ look: 'clean' }), /font-size:3\.83/);
});
