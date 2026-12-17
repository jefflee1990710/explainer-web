/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import { HIGGSFIELD_STATIC_MODELS, HIGGSFIELD_KLING_45_ID } from '@/service/canvas/catalog/higgsfield-models';
import type { ModelNodeCardView } from './model-node-card-view';
import { VideoPromptModeField } from './video-prompt-mode-field';

Object.assign(globalThis, { React });

test('Raw is the default and only enhanced modes explain automatic first-frame analysis', () => {
  const raw = renderToStaticMarkup(<VideoPromptModeField isZh={false} disabled={false} onChange={assert.fail} />);
  assert.match(raw, /value="raw" selected="">Raw/);
  assert.doesNotMatch(raw, /first frame/);
  for (const value of ['enhance', 'cinematic', 'director'] as const) {
    for (const isZh of [true, false]) {
      const html = renderToStaticMarkup(<VideoPromptModeField {...{ value, isZh }} disabled onChange={assert.fail} />);
      assert.match(html, /disabled=""/);
      assert.match(html, isZh ? /執行時會自動分析已連接的首幀.*保留原始提示詞/ : /On run.*first frame.*original prompt intact/);
      assert.match(html, isZh ? /原文.*增強.*電影感.*導演/ : /Raw.*Enhance.*Cinematic.*Director/);
    }
  }
});

test('changing the mode on a video card only patches videoPromptMode', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const { ModelNodeCardFields } = await import('./model-node-card-fields');
  const root = createRoot(document.getElementById('root')!);
  const spec = HIGGSFIELD_STATIC_MODELS.find(m => m.id === HIGGSFIELD_KLING_45_ID)!;
  const updates: unknown[] = [];
  const view = { spec, id: 'clip', data: { prompt: 'Follow the train' }, toolParams: {}, edges: [], nodes: [],
    onUpdateNodeData: (...args: unknown[]) => updates.push(args) } as unknown as ModelNodeCardView;
  try {
    await act(async () => root.render(<ModelNodeCardFields {...view} />));
    const select = document.querySelector<HTMLSelectElement>('select[aria-describedby]')!;
    assert.equal(select.value, 'raw');
    await act(async () => {
      select.value = 'director';
      select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    assert.deepEqual(updates, [['clip', { videoPromptMode: 'director' }]]);
    await act(async () => root.render(<ModelNodeCardFields {...view} spec={{ ...spec, category: 'image' }} />));
    assert.equal(document.querySelector('option[value="director"]'), null);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
