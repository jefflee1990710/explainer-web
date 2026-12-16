/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import { ModelNodeCardHeader } from './model-node-card-header';
import type { ModelNodeCardView } from './model-node-card-view';
import { CanvasNodeActionsContext, type CanvasNodeActionsContextValue } from './port-colors';

it('keeps the model visible while editing a label and never saves the fallback', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const host = document.getElementById('root')!;
  const root = createRoot(host);
  const updates: unknown[] = [];
  const actions = { locale: 'en', nodes: [], onUpdateNodeData: (...args: unknown[]) => updates.push(args) } as unknown as CanvasNodeActionsContextValue;
  const render = (label?: string, isBusy = false) => {
    const view = { ...actions, id: 'n', data: { label }, spec: { id: 'test', category: 'image', providerModelId: 'test' }, displayName: 'Seedream 5.5', isBusy } as unknown as ModelNodeCardView;
    return act(async () => root.render(<CanvasNodeActionsContext.Provider value={actions}><ModelNodeCardHeader {...view} /></CanvasNodeActionsContext.Provider>));
  };
  const rename = () => host.querySelector<HTMLButtonElement>('button[title="Rename"]')!;
  const edit = async (value: string, key: string) => {
    await act(async () => rename().click());
    assert.match(host.textContent!, /Seedream 5\.5/);
    const input = host.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await act(async () => { input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true })); });
  };
  try {
    await render();
    assert.match(host.textContent!, /UnnamedSeedream 5\.5/);
    await edit(' Intro ', 'Enter');
    await render('Intro');
    assert.match(host.textContent!, /IntroSeedream 5\.5/);
    await edit('discard', 'Escape');
    await edit('   ', 'Enter');
    assert.deepEqual(updates, [['n', { label: 'Intro' }], ['n', { label: undefined }]]);
    await render('  ', true);
    assert.match(host.textContent!, /UnnamedSeedream 5\.5/);
    assert.equal(rename().disabled, true);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
