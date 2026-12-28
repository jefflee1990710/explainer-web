/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import { STATIC_CANVAS_MODELS as catalog } from '@/service/canvas/catalog/model-catalog';
import { CanvasNodeActionsContext, type CanvasNodeActionsContextValue } from './port-colors';
import type { ModelNodeCardView } from './model-node-card-view';
import { ModelNodeCardRun } from './model-node-card-run';
import { ModelNodeFailedBanner } from './model-node-failed-banner';

test('recovery connects only on click and offers editable moderation actions without running', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, { React, window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  const spec = catalog.find(m => m.id === 'openrouter:bytedance-seed/seedream-5-5')!;
  const data = { modelId: spec.id, status: 'failed', lastError: 'INVALID_INPUTS:prompt' };
  const calls: string[] = [];
  const view = { id: 't', data, spec, catalog, status: 'failed', edges: [], pendingOutfits: [], missingRequiredLabels: ['Prompt'],
    nodes: [{ id: 't', type: 'model', data }, { id: 'p', type: 'prompt', data: { text: 'A bird' } }],
    promptPort: spec.inputs.find(p => p.id === 'prompt'), setPromptEditorOpen: () => calls.push('edit'), onRunNode: () => calls.push('run'),
  } as unknown as ModelNodeCardView;
  const actions: Partial<CanvasNodeActionsContextValue> = {
    onConnectInputs: (id, wires) => calls.push(`${id}:${wires[0].source}`),
    onRevisePrompt: id => calls.push(`revise:${id}`),
  };
  const render = (isZh = false) => act(async () => root.render(<CanvasNodeActionsContext.Provider value={actions as CanvasNodeActionsContextValue}>
    <ModelNodeFailedBanner data={view.data} isZh={isZh} /><ModelNodeCardRun {...view} isZh={isZh} />
  </CanvasNodeActionsContext.Provider>));
  const click = (label: string) => act(async () => Array.from(document.querySelectorAll('button')).find(b => b.textContent === label)!.click());
  try {
    await render();
    assert.match(document.body.textContent!, /Show me how/);
    assert.deepEqual(calls, []);
    await click('Connect automatically');
    view.missingRequiredLabels = [];
    view.data = { ...view.data, lastError: 'CONTENT_POLICY', lastJobId: 'a'.repeat(24), lastCostUsd: 0.1, lastRefundJobId: 'b'.repeat(24), lastRefundedUsd: 0.1 };
    await render();
    assert.match(document.body.textContent!, /Refund unconfirmed/);
    await click('Help me revise');
    await click('Edit prompt');
    view.data.lastRefundJobId = view.data.lastJobId;
    await render(true);
    assert.match(document.body.textContent!, /已退款/);
    assert.match(document.body.textContent!, /編輯提示詞/);
    assert.deepEqual(calls, ['t:p', 'revise:t', 'edit']);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
