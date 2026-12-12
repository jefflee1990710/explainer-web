// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { test } from 'node:test';
import React, { act, useState } from 'react';
// @ts-expect-error jsdom is an existing transitive dependency without declarations.
import { JSDOM } from 'jsdom';
import { CanvasReferenceInput } from './canvas-reference-input';
import type { CanvasNode } from '@/model/canvas';

const nodes: CanvasNode[] = [{ id: 'n1', type: 'prompt', position: {x:0,y:0}, data: { label: 'Opening shot' } }];

test('named inline references keep IDs, insert at caret, delete atomically, and paste only text', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const host = document.getElementById('root')!;
  const root = createRoot(host);
  let latest = '';
  let insertion: {reference:string;seq:number}|null = null;
  let overflow = 0;
  function Harness() {
    const [value, setValue] = useState('Hello world');
    latest = value;
    return <CanvasReferenceInput value={value} nodes={nodes} groups={[]} insert={insertion} onValue={setValue} onOverflow={() => overflow++} maxLength={100} aria-label="Message" placeholder="Write here" />;
  }
  try {
    await act(async () => root.render(<Harness />));
    const field = host.querySelector<HTMLElement>('[role="textbox"]');
    assert.ok(field, 'uses an accessible inline editor');
    field.focus();
    const range = document.createRange();
    range.setStart(field.firstChild!, 6); range.collapse(true);
    window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
    field.dispatchEvent(new dom.window.Event('keyup', { bubbles: true }));
    insertion = { reference: '[node:n1]', seq: 1 };
    await act(async () => root.render(<Harness />));
    const chip = field.querySelector<HTMLElement>('[data-reference]')!;
    assert.ok(chip);
    assert.equal(chip.textContent, 'Opening shot');
    assert.equal(chip.getAttribute('contenteditable'), 'false');
    assert.equal(field.textContent, 'Hello Opening shot world');
    assert.equal(latest, 'Hello [node:n1] world');
    assert.doesNotMatch(field.textContent!, /\[node:/);
    const after = document.createRange(); after.setStartAfter(chip); after.collapse(true);
    window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(after);
    await act(async () => field.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true })));
    assert.equal(latest, 'Hello  world');
    assert.equal(field.querySelector('[data-reference]'), null);
    const paste = new dom.window.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { getData: (type:string) => type === 'text/plain' ? '<img src=x onerror=alert(1)>' : '<b>unsafe</b>' } });
    await act(async () => field.dispatchEvent(paste));
    assert.ok(String(latest).includes('<img src=x onerror=alert(1)>'));
    assert.equal(field.querySelector('img,b'), null);
    const tooLong = new dom.window.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(tooLong, 'clipboardData', { value: { getData: () => 'x'.repeat(101) } });
    await act(async () => field.dispatchEvent(tooLong));
    assert.equal(overflow, 1);
    assert.ok(String(latest).length <= 100);
  } finally { await act(async () => root.unmount()); dom.window.close(); }
});
