/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import { HIGGSFIELD_STATIC_MODELS, HIGGSFIELD_KLING_45_ID } from '@/service/canvas/catalog/higgsfield-models';
import { ModelNodeCardFields } from './model-node-card-fields';
import type { ModelNodeCardView } from './model-node-card-view';

test('Kling measures the current start image and restores the saved text ratio on disconnect', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, { React, window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  const spec = HIGGSFIELD_STATIC_MODELS.find(m => m.id === HIGGSFIELD_KLING_45_ID)!;
  const edge = { source: 'image', target: 'clip', targetHandle: 'startImage' };
  const view = { spec, id: 'clip', data: { aspectRatio: '4:3' }, toolParams: {}, edges: [edge],
    nodes: [{ id: 'image', type: 'media', data: { mediaUrl: 'original.png' } }],
    onUpdateNodeData: () => assert.fail('measurement must not write node data') } as unknown as ModelNodeCardView;
  const render = () => act(async () => root.render(<ModelNodeCardFields {...view} />));
  try {
    await render();
    assert.equal(document.querySelector('[aria-label="Ratio: 4:3"]'), null);
    const image = document.querySelector('img')!;
    Object.defineProperties(image, { naturalWidth: { value: 800 }, naturalHeight: { value: 1000 } });
    await act(async () => { image.dispatchEvent(new dom.window.Event('load')); });
    assert.match(document.body.textContent!, /Start frame · 4:5/);
    view.nodes[0].data.mediaUrl = 'replacement.png';
    await render();
    assert.match(document.body.textContent!, /Match first frame/);
    await act(async () => { document.querySelector('img')!.dispatchEvent(new dom.window.Event('error')); });
    assert.equal(document.querySelector('img'), null);
    view.edges = [];
    await render();
    assert.equal(document.querySelector<HTMLButtonElement>('[aria-label="Ratio: 4:3"]')?.disabled, false);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
