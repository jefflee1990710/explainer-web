/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import { ReactFlowProvider } from '@xyflow/react';
import { STATIC_CANVAS_MODELS as catalog } from '@/service/canvas/catalog/model-catalog';
import type { CanvasNodeData } from '@/model/canvas';
import type { ModelNodeCardView } from './model-node-card-view';
import { sketchDefaults } from './sketch-options';
import { ModelNodeCardFields } from './model-node-card-fields';
import { ModelNodeCardRun } from './model-node-card-run';

test('sketch card shows prompt, drawing, style thumbnail and reference, blocks Run during upload, removes only the reference', async () => {
  const dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true });
  Object.assign(globalThis, { React, window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  const data = sketchDefaults(catalog);
  const base = 'https://abc.public.blob.vercel-storage.com/canvas/uploads/user_1/';
  data.toolParams = { ...data.toolParams, sketchUrl: base + 'drawing.png', referenceUrl: base + 'photo.jpg', styleId: 'watercolor' };
  const spec = catalog.find(m => m.id === data.modelId)!;
  let patch: Partial<CanvasNodeData> = {};
  const view = { id: 'sketch', spec, catalog, data, toolParams: data.toolParams, nodes: [], edges: [], locale: 'en',
    promptPort: spec.inputs.find(p => p.id === 'prompt'), templateVars: [], incomingByHandle: new Map(),
    canRun: true, missingRequiredLabels: [], pendingOutfits: [], referenceUploading: true,
    onUpdateNodeData: (_: string, next: Partial<CanvasNodeData>) => { patch = next; } } as unknown as ModelNodeCardView;
  try {
    const render = () => act(async () => root.render(<ReactFlowProvider><ModelNodeCardFields {...view} /><ModelNodeCardRun {...view} /></ReactFlowProvider>));
    await render();
    assert.ok(document.querySelector('[aria-label="Edit prompt"]'));
    assert.ok(document.querySelector('img[src$="watercolor-preview.webp"]'));
    assert.ok(document.querySelector('img[src$="drawing.png"]'));
    const run = () => Array.from(document.querySelectorAll('button')).find(b => b.textContent === 'Run')!;
    assert.equal(run().disabled, true);
    Object.assign(view, { referenceUploading: false });
    await render();
    assert.equal(run().disabled, false);
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Remove reference"]')!.click());
    assert.equal(patch.toolParams?.referenceUrl, undefined);
    assert.equal(patch.toolParams?.sketchUrl, data.toolParams.sketchUrl);
    assert.equal(patch.toolParams?.styleId, 'watercolor');
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
