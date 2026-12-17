import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
const { JSDOM } = createRequire(import.meta.url)('jsdom') as { JSDOM: new (html: string) => { window: Window & typeof globalThis } };
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { CanvasDeleteButton } from './canvas-delete-button';

test('one trash click shows the canvas name, cancel keeps it, confirm deletes once', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const { document, HTMLDialogElement } = dom.window;
  Object.assign(globalThis, { window: dom.window, document, IS_REACT_ACT_ENVIRONMENT: true });
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  const root = createRoot(document.querySelector('#root')!);
  let calls = 0;
  const click = (selector: string) => act(async () => { document.querySelector<HTMLButtonElement>(selector)!.click(); });
  try {
    await act(async () => root.render(createElement(CanvasDeleteButton, { title: 'Story Demo', isZh: false, onConfirm: () => { calls++; } })));
    await click('button');
    assert.match(document.querySelector('dialog[open]')?.textContent ?? '', /Story Demo/);
    await click('dialog button:first-of-type');
    assert.equal(document.querySelector('dialog[open]'), null);
    assert.equal(calls, 0);
    await click('button');
    await click('dialog button:last-of-type');
    assert.equal(calls, 1);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
