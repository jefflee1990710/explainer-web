// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { test } from 'node:test';
import React, { act, useState } from 'react';
// @ts-expect-error jsdom is an existing transitive dependency without declarations.
import { JSDOM } from 'jsdom';
import { CanvasReferenceInput } from './canvas-reference-input';

test('IME keeps its DOM until composition ends, Enter is guarded, and disabled editors reject paste', async () => {
  const dom = new JSDOM('<div id="root"></div>', {url:'http://localhost'});
  Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,React,IS_REACT_ACT_ENVIRONMENT:true});
  const {createRoot} = await import('react-dom/client');
  const host = document.getElementById('root')!;
  const root = createRoot(host);
  const values:string[] = [];
  let keys = 0;
  let disabled = false;
  function Harness() {
    const [value,setValue] = useState('');
    return <CanvasReferenceInput value={value} nodes={[]} groups={[]} disabled={disabled} onOverflow={() => {}} onValue={text => {values.push(text);setValue(text);}} onKeyDown={() => keys++} />;
  }
  try {
    await act(async () => root.render(<Harness />));
    const field = host.querySelector<HTMLElement>('[role="textbox"]')!;
    await act(async () => field.dispatchEvent(new dom.window.CompositionEvent('compositionstart',{bubbles:true})));
    field.textContent = '中文';
    await act(async () => field.dispatchEvent(new dom.window.InputEvent('input',{bubbles:true,isComposing:true})));
    await act(async () => field.dispatchEvent(new dom.window.KeyboardEvent('keydown',{bubbles:true,key:'Enter',isComposing:true})));
    assert.deepEqual(values,[]);
    assert.equal(keys,0);
    assert.equal(field.textContent,'中文');
    await act(async () => field.dispatchEvent(new dom.window.CompositionEvent('compositionend',{bubbles:true})));
    assert.deepEqual(values,['中文']);
    disabled = true;
    await act(async () => root.render(<Harness />));
    assert.equal(field.getAttribute('contenteditable'),'false');
    assert.equal(field.getAttribute('aria-disabled'),'true');
    const paste = new dom.window.Event('paste',{bubbles:true,cancelable:true});
    Object.defineProperty(paste,'clipboardData',{value:{getData:()=>'blocked'}});
    await act(async () => field.dispatchEvent(paste));
    assert.deepEqual(values,['中文']);
  } finally {await act(async () => root.unmount());dom.window.close();}
});
