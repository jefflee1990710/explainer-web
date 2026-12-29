// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { test } from 'node:test';
import React, { act, useState } from 'react';
// @ts-expect-error jsdom is an existing transitive dependency without declarations.
import { JSDOM } from 'jsdom';
import { CanvasReferenceInput } from './canvas-reference-input';

test('IME keeps its DOM until composition ends, Enter is guarded, and disabled editors reject paste', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const host = document.getElementById('root')!;
  const root = createRoot(host);
  const values: string[] = [];
  let keys = 0;
  let disabled = false;
  function Harness() {
    const [value, setValue] = useState('');
    return (
      <CanvasReferenceInput
        value={value}
        nodes={[]}
        groups={[]}
        disabled={disabled}
        onOverflow={() => {}}
        onValue={(text) => {
          values.push(text);
          setValue(text);
        }}
        onKeyDown={() => keys++}
      />
    );
  }
  try {
    await act(async () => root.render(<Harness />));
    const field = host.querySelector<HTMLElement>('[role="textbox"]')!;
    await act(async () =>
      field.dispatchEvent(new dom.window.CompositionEvent('compositionstart', { bubbles: true })),
    );
    field.textContent = '中文';
    await act(async () =>
      field.dispatchEvent(new dom.window.InputEvent('input', { bubbles: true, isComposing: true })),
    );
    await act(async () =>
      field.dispatchEvent(
        new dom.window.KeyboardEvent('keydown', { bubbles: true, key: 'Enter', isComposing: true }),
      ),
    );
    assert.deepEqual(values, []);
    assert.equal(keys, 0);
    assert.equal(field.textContent, '中文');
    await act(async () =>
      field.dispatchEvent(new dom.window.CompositionEvent('compositionend', { bubbles: true })),
    );
    assert.deepEqual(values, ['中文']);
    disabled = true;
    await act(async () => root.render(<Harness />));
    assert.equal(field.getAttribute('contenteditable'), 'false');
    assert.equal(field.getAttribute('aria-disabled'), 'true');
    const paste = new dom.window.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'blocked' } });
    await act(async () => field.dispatchEvent(paste));
    assert.deepEqual(values, ['中文']);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});

test('collab Enter sends once, Shift+Enter adds a newline and mentions take priority', async () => {
  const { ChatComposer } = await import('./chat-composer');
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    React,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const host = document.getElementById('root')!;
  const root = createRoot(host);
  const sent: string[] = [];
  function Harness() {
    const [value, onValue] = useState('hello');
    return (
      <ChatComposer
        nodes={[{ id: 'one', type: 'prompt', data: { label: 'Shot' }, position: { x: 0, y: 0 } }]}
        groups={[]}
        value={value}
        onValue={onValue}
        onOverflow={() => {}}
        sending={false}
        isZh={false}
        send={() => sent.push(value)}
      />
    );
  }
  try {
    await act(async () => root.render(<Harness />));
    const field = host.querySelector<HTMLElement>('[role="textbox"]')!;
    const enter = (opts: KeyboardEventInit = {}) =>
      act(async () => {
        field.dispatchEvent(
          new dom.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter', ...opts }),
        );
      });
    await enter({ isComposing: true });
    await enter({ repeat: true });
    await enter({ shiftKey: true });
    assert.deepEqual(sent, []);
    await enter();
    assert.equal(sent.length, 1);
    assert.match(sent[0], /\n/);
    await act(async () => host.querySelector<HTMLButtonElement>('button[type="button"]')!.click());
    await enter();
    assert.equal(sent.length, 1);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
