/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import { SketchBoard } from './sketch-board';

test('draws and resumes a draft without committing it, then saves cleared paper as an empty URL', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://example.com' });
  const win = dom.window;
  Object.assign(globalThis, { window: win, document: win.document, HTMLElement: win.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true });
  win.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  win.HTMLCanvasElement.prototype.setPointerCapture = () => {};
  win.HTMLCanvasElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 640, height: 360 });
  let drawn = false;
  const ctx = {
    fillRect() { drawn = false; }, stroke() { drawn = true; }, beginPath() {}, moveTo() {}, lineTo() {},
    getImageData: () => ({ data: Uint8ClampedArray.of(255, 255, 255, 255) }),
  };
  win.HTMLCanvasElement.prototype.getContext = () => ctx;
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  const changes: string[] = [];
  const open = () => act(async () => document.querySelector('button')!.click());
  const click = (text: string) => act(async () => {
    Array.from(document.querySelectorAll<HTMLButtonElement>('dialog button')).find(b => b.textContent === text)!.click();
  });
  try {
    await act(async () => root.render(<SketchBoard value="" aspectRatio="16:9" isZh={false} onChange={url => changes.push(url)} />));
    await open();
    const canvas = document.querySelector('canvas')!;
    assert.equal(canvas.width, 1280);
    for (const name of ['pointerdown', 'pointerup']) {
      await act(async () => { canvas.dispatchEvent(new win.MouseEvent(name, { clientX: 30, clientY: 40, bubbles: true })); });
    }
    assert.equal(drawn, true);
    await click('Close');
    drawn = false;
    await open();
    assert.equal(drawn, true);
    assert.deepEqual(changes, []);
    await click('Clear');
    assert.equal(drawn, false);
    await click('Save');
    assert.deepEqual(changes, ['']);
    assert.equal(document.querySelector('dialog'), null);
  } finally {
    await act(async () => root.unmount());
    win.close();
  }
});
