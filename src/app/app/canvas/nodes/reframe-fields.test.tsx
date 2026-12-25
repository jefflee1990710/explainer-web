/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import { STATIC_CANVAS_MODELS as catalog } from '@/service/canvas/catalog/model-catalog';
import { DEPTH_REFRAME_MODEL_ID } from '@/service/canvas/core/depth-reframe';
import type { CanvasNode } from '@/model/canvas';
import { smartChoices } from '../workspace/smart-connection';
import type { ModelNodeCardView } from './model-node-card-view';
import { CanvasNodeActionsContext, type CanvasNodeActionsContextValue } from './port-colors';
import { ModelNodeCardHeader } from './model-node-card-header';
import { ModelNodeCardRun } from './model-node-card-run';
import { ReframeFields } from './reframe-fields';
import { ReframeEditor } from './reframe-editor';
import { preset } from './reframe-camera';

const position = { x: 0, y: 0 };
const nodes: CanvasNode[] = [
  { id: 'photo', type: 'media', position, data: { mediaKind: 'image', mediaUrl: 'photo.png' } },
  { id: 'map', type: 'media', position, data: { mediaKind: 'image', mediaUrl: 'map.png' } },
  { id: 'view', type: 'model', position, data: { modelId: DEPTH_REFRAME_MODEL_ID } },
];
const edges = ['originalImage', 'depthMap'].map((targetHandle, i) => ({
  id: targetHandle, target: 'view', targetHandle, source: nodes[i].id, sourceHandle: 'output',
}));

test('free editor is discoverable from either input but not offered as a generated result', () => {
  const choices = smartChoices({ nodeId: 'photo', id: 'output', type: 'source' }, position, nodes, [], catalog, false);
  const upstream = smartChoices({ nodeId: 'view', id: 'originalImage', type: 'target' }, position, nodes, [], catalog, false);
  assert.ok(!upstream.some(c => c.node.data.modelId === DEPTH_REFRAME_MODEL_ID));
  assert.deepEqual(choices.filter(c => c.node.data.modelId === DEPTH_REFRAME_MODEL_ID)
    .map(c => [c.edge.targetHandle, c.price]), [['originalImage', 'Free'], ['depthMap', 'Free']]);
});

test('card distinguishes free editing from unavailable generation and hides generic Run', () => {
  const spec = catalog.find(m => m.id === DEPTH_REFRAME_MODEL_ID)!;
  const view = { spec, nodes, data: nodes[2].data, displayName: spec.name, edges, catalog } as unknown as ModelNodeCardView;
  const context = { nodes, locale: 'en' } as unknown as CanvasNodeActionsContextValue;
  const html = renderToStaticMarkup(<CanvasNodeActionsContext.Provider value={context}>
    <ModelNodeCardHeader {...view} /><ModelNodeCardRun {...view} />
  </CanvasNodeActionsContext.Provider>);
  assert.match(html, /Free editor/);
  assert.doesNotMatch(html, />Run<|>unavailable</);
});

test('editor safety: require both inputs and do not create a WebGL canvas inside the card', () => {
  const view = { id: 'view', catalog, nodes, edges, toolParams: {} } as unknown as ModelNodeCardView;
  const html = renderToStaticMarkup(<ReframeFields {...view} />);
  assert.match(html, /Edit Camera/);
  assert.match(html, /Original camera/);
  assert.match(html, /disabled=""[^>]*>.*Run/);
  assert.doesNotMatch(html, /<canvas/);
  assert.match(renderToStaticMarkup(<ReframeFields {...view} edges={edges.slice(1)} />), /disabled=""/);
});

test('interactive card offers eligible generators, selected image pricing and resolution', () => {
  const toolParams = { imageModelId:'openrouter:bytedance-seed/seedream-5-5' };
  const view = { id:'view', catalog,nodes,edges,toolParams,data:{ resolution:'2k' } } as unknown as ModelNodeCardView;
  const html = renderToStaticMarkup(<ReframeFields {...view} />);
  assert.match(html,/Image model/);
  assert.match(html,/Resolution/);
  assert.doesNotMatch(html,/\$|0\.0918/);
  assert.doesNotMatch(html,/4K/);
});

test('loading a rounded source retains the selected Nano Banana 3 and generation estimate', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  const view = { id: 'view', catalog, nodes, edges,
    toolParams: { imageModelId: 'google:gemini-nano-banana-3' }, data: { resolution: '2k' },
  } as unknown as ModelNodeCardView;
  try {
    const context = { reframe: { canvasId: 'canvas' } } as unknown as CanvasNodeActionsContextValue;
    const render = (props: Partial<ModelNodeCardView> = {}) => act(async () => root.render(
      <CanvasNodeActionsContext.Provider value={context}><ReframeFields {...view} {...props} /></CanvasNodeActionsContext.Provider>));
    await render();
    const image = document.querySelector('img')!;
    Object.defineProperties(image, { naturalWidth: { value: 1376 }, naturalHeight: { value: 768 } });
    await act(async () => image.dispatchEvent(new dom.window.Event('load')));
    assert.equal(document.querySelector('select')?.value, 'google:gemini-nano-banana-3');
    assert.match(document.body.textContent!, /16:9/);
    assert.doesNotMatch(document.body.textContent!, /No model supports/);
    const run = () => Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('Run'))!;
    assert.equal(run().disabled, false);
    assert.doesNotMatch(document.body.textContent!, /\$|0\.0907/);
    const camera = preset('High Angle');
    const toolParams = { ...view.toolParams, camera, cameraSources: { originalImage: 'photo.png', depthMap: 'map.png' } };
    await render({ toolParams });
    assert.match(document.body.textContent!, /Saved camera/);
    assert.equal(run().disabled, false);
    await render({ toolParams: { ...toolParams, cameraSources: { ...toolParams.cameraSources, depthMap: 'old.png' } } });
    assert.equal(run().disabled, true);
    await render({ isFlowRunning: true });
    assert.equal(run().disabled, true);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});

test('card double-click starts one offscreen load, handles failure and never submits in read-only mode', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  const view = { id: 'view', catalog, nodes, edges,
    toolParams: { imageModelId: 'google:gemini-nano-banana-3' }, data: { resolution: '2k' },
  } as unknown as ModelNodeCardView;
  const originalFetch = globalThis.fetch;
  let loads = 0;
  const started = Promise.withResolvers<void>();
  globalThis.fetch = async () => { loads++; started.resolve(); throw Error('CORS'); };
  const render = (readOnly: boolean) => act(async () => root.render(
    <CanvasNodeActionsContext.Provider value={{ readOnly, reframe: { canvasId: 'canvas' } } as unknown as CanvasNodeActionsContextValue}>
      <ReframeFields {...view} />
    </CanvasNodeActionsContext.Provider>));
  try {
    await render(true);
    const image = document.querySelector('img')!;
    Object.defineProperties(image, { naturalWidth: { value: 1376 }, naturalHeight: { value: 768 } });
    await act(async () => image.dispatchEvent(new dom.window.Event('load')));
    const run = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes('Run'))!;
    assert.equal(run.disabled, true);
    await render(false);
    assert.equal(run.disabled, false);
    await act(async () => { run.click(); run.click(); await started.promise; });
    assert.equal(loads, 1);
    assert.equal(run.disabled, false);
    assert.match(document.querySelector('[role=alert]')!.textContent!, /WebGL/);
    assert.equal(document.querySelector('dialog, canvas'), null);
  } finally {
    globalThis.fetch = originalFetch;
    await act(async () => root.unmount());
    dom.window.close();
  }
});

test('editor labels distinguish paid generation from saving camera settings only', () => {
  const html = renderToStaticMarkup(<ReframeEditor originalImage="photo.png" depthMap="map.png" isZh={false}
    canQuote onApply={() => {}} onClose={() => {}} />);
  assert.match(html, /Generate AI image/);
  assert.doesNotMatch(html, /\$0\.0918|displayed price/);
  assert.doesNotMatch(html, /confirmation/);
  assert.match(html, /Save camera only/);
  assert.match(html, /does not generate/);
});

test('editor discloses full source dimensions and the different AI output ratio before generation', () => {
  for (const [width, height, ratio] of [[1376, 768, '16:9'], [768, 1376, '9:16']] as const) {
    const html = renderToStaticMarkup(<ReframeEditor originalImage="photo.png" depthMap="map.png" isZh={false}
      sourceDimensions={{ width, height }} onGenerate={async () => {}} onApply={() => {}} onClose={() => {}} />);
    assert.ok(html.includes(`Source: ${width} × ${height} px`));
    assert.ok(html.includes(`AI output: ${ratio}`));
    assert.match(html, /not cropped/);
  }
  const html = renderToStaticMarkup(<ReframeEditor originalImage="photo.png" depthMap="map.png" isZh={false}
    sourceDimensions={{ width: 1344, height: 768 }} onApply={() => {}} onClose={() => {}} />);
  assert.match(html, /within 1%/);
});

test('editor exposes generation blockers without hiding free editing actions', () => {
  const html = renderToStaticMarkup(<ReframeEditor originalImage="photo.png" depthMap="map.png" isZh={false}
    generationIssue="Choose a compatible image model on the card, then reopen the editor."
    onApply={() => {}} onClose={() => {}} />);
  assert.match(html, /Choose a compatible image model/);
  assert.match(html, /Export View/);
  assert.match(html, /Save camera only/);
});

test('read failure, context loss and cancel cannot save or generate', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const originalFetch = globalThis.fetch;
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  const previous = preset('High Angle');
  let saved = previous, charges = 0, cancelled = false;
  globalThis.fetch = async () => { throw Error('CORS'); };
  try {
    await act(async () => root.render(<ReframeEditor originalImage="photo.png" depthMap="map.png" isZh={false}
      initial={previous} onApply={c => { saved = c; }} onClose={() => { cancelled = true; }}
      onGenerate={async () => { charges++; }} />));
    assert.ok(document.querySelector('[role="alert"]'));
    await act(async () => { document.querySelector('canvas')!.dispatchEvent(new dom.window.Event('webglcontextlost')); });
    const button = (name: string) => Array.from(document.querySelectorAll('button')).find(b => b.textContent === name)!;
    for (const name of ['Generate AI image', 'Save camera only', 'Export View']) {
      assert.equal(button(name).disabled, true);
      button(name).click();
    }
    await act(async () => button('Cancel').click());
    assert.ok(cancelled);
    assert.deepEqual(saved, previous);
    assert.equal(charges, 0);
  } finally {
    globalThis.fetch = originalFetch;
    await act(async () => root.unmount());
    dom.window.close();
  }
});
