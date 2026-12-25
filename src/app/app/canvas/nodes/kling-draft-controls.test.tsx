/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import { HIGGSFIELD_STATIC_MODELS } from '@/service/canvas/catalog/higgsfield-models';
import { KlingDraftControls } from './kling-draft-controls';
import type { ModelNodeCardView } from './model-node-card-view';

test('defaults to full, confirms only the displayed completed draft at its original price', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, { React, window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  const calls:unknown[]=[];
  const view = { spec:HIGGSFIELD_STATIC_MODELS[0], id:'n', data:{durationSeconds:45},
    onFinalizeDraft:(...args:unknown[])=>calls.push(args) } as unknown as ModelNodeCardView;
  const render = () => act(async () => root.render(<KlingDraftControls {...view} />));
  try {
    await render();
    assert.equal(document.querySelector('select')?.value,'1080p');
    assert.equal(document.querySelector('button'),null);
    Object.assign(view.data,{lastJobId:'draft',status:'completed',outputUrl:'video',klingDraft:{jobId:'draft',seconds:5}});
    await render();
    const button=document.querySelector('button')!;
    assert.doesNotMatch(document.body.innerHTML, /\$|USD/);
    window.confirm=message=>{assert.doesNotMatch(String(message), /\$|USD/);assert.match(String(message), /credits/i);return false;};
    button.click();
    assert.deepEqual(calls,[]);
    window.confirm=()=>true;
    button.click();
    assert.deepEqual(calls,[['n',{jobId:'draft',confirmedUsd:1.773}]]);
    view.data.lastJobId='another';
    await render();
    assert.equal(document.querySelector('button'),null);
  } finally { await act(async()=>root.unmount());dom.window.close(); }
});
