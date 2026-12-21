// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Node test runner only
import assert from 'node:assert/strict';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- Node test runner only
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom is an existing transitive dependency without declarations.
import { JSDOM } from 'jsdom';
import { CanvasNodeActivity } from './canvas-node-activity';
import { CanvasNodeNavigator } from './canvas-node-navigator';
import { buildNavigator } from './node-navigator';

test('navigator keyboard, running focus, filter and paid retry use exact node IDs', async () => {
  const dom = new JSDOM('<main></main>', { pretendToBeVisual: true });
  const { window } = dom;
  Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  window.HTMLDialogElement.prototype.showModal = () => {};
  window.HTMLDialogElement.prototype.close = () => {};
  window.HTMLElement.prototype.scrollIntoView = () => {};
  const { createRoot } = await import('react-dom/client');
  const host = document.querySelector('main')!;
  const root = createRoot(host);
  const index = buildNavigator(['a','b','c'].map(id => ({ id, type: 'model', position: { x: 0, y: 0 },
    data: { label: 'Duplicate', status: id === 'c' ? 'failed' : 'running', lastError: id === 'c' ? '429 SECRET' : undefined } })), [], new Map(), new Set(), new Set());
  const focused: string[][] = [];
  const retries: string[] = [];
  const click = async (text: string) => act(async () => {
    const button = Array.from(host.querySelectorAll('button')).find(b => b.textContent === text);
    assert.ok(button, text);
    button.click();
  });
  try {
    await act(async () => root.render(<CanvasNodeNavigator index={index} isZh={false} onClose={() => {}}
      onFocus={rows => focused.push(rows.map(row => row.id))} onRetry={async id => { retries.push(id); }} />));
    for (const key of ['ArrowDown', 'Enter']) await act(async () => {
      host.querySelector('input')!.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
    });
    await click('Focus running nodes');
    await click('Failed 1');
    assert.match(host.textContent!, /RATE_LIMITED/);
    assert.doesNotMatch(host.textContent!, /SECRET/);
    await act(async () => host.querySelector<HTMLButtonElement>('button[title="c"]')!.click());
    assert.deepEqual(focused, [['b'], ['a','b'], ['c']]);
    window.confirm = () => false;
    await click('Retry');
    assert.deepEqual(retries, []);
    window.confirm = () => true;
    await click('Retry');
    assert.deepEqual(retries, ['c']);

    const reserved = buildNavigator(['parent', 'child', 'later', 'locked'].map(id => ({ id, type: 'model', position: { x: 0, y: 0 },
      data: { label: id, status: 'completed' } })), [], new Map(), new Set(['parent', 'child']), new Set(), new Map([
      ['child', { flowRunId: 'f', canResolve: true, blockers: [{ id: 'parent', reason: 'outdated' as const }],
        outdatedInputs: [{ id: 'parent', outputUrl: 'preview' }] }],
      ['later', { flowRunId: 'f', canResolve: true, blockers: [] }],
      ['locked', { flowRunId: 'f', canResolve: false, blockers: [] }],
    ]));
    const resolved: [string, boolean][] = [];
    await act(async () => root.render(<CanvasNodeNavigator index={reserved} isZh={false} onClose={() => {}}
      onFocus={rows => focused.push(rows.map(row => row.id))} onResolveWait={(id, run) => resolved.push([id, run])} />));
    await click('Needs attention 1');
    await click('parent · Outdated output');
    assert.deepEqual(focused.at(-1), ['parent']);
    await click('Run Anyway');
    await click('Waiting 2');
    assert.doesNotMatch(host.textContent!, /Run Anyway/);
    assert.equal(host.textContent!.match(/Cancel Waiting/g)?.length, 1);
    await click('Cancel Waiting');
    assert.deepEqual(resolved, [['child', true], ['later', false]]);
    await act(async () => root.render(<CanvasNodeActivity index={reserved} isZh onOpen={() => {}} onFocus={() => {}} />));
    assert.match(host.textContent!, /1 需要處理 · 2 等待中/);
    assert.doesNotMatch(host.textContent!, /執行中|排隊中/);
  } finally {
    await act(async () => root.unmount());
    window.close();
  }
});
