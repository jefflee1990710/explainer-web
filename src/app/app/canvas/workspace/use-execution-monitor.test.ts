import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom is a transitive dependency without declarations.
import { JSDOM } from 'jsdom';
import { toast } from 'sonner';
import type { WaitInfo } from '@/service/canvas/core/execution-monitor';
import { useExecutionMonitor } from './use-execution-monitor';

test('alerts once after five seconds across repeated polls, then rearms after recovery', async t => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  t.after(async () => { await act(async () => root.unmount()); dom.window.close(); });
  const warn = t.mock.method(toast, 'warning', () => 'notice');
  t.mock.method(toast, 'dismiss', () => {});
  const timers = new Map<number, () => void>();
  let serial = 0;
  dom.window.setTimeout = (fn: () => void, delay: number) => {
    assert.equal(delay, 5000);
    timers.set(++serial, fn);
    return serial;
  };
  dom.window.clearTimeout = (id: number) => timers.delete(id);
  const open = () => {};
  const wait: WaitInfo = { flowRunId: 'flow', canResolve: true, blockers: [{id: 'root', reason: 'missing'}] };
  function Monitor({ blocked }: { blocked: boolean }) {
    useExecutionMonitor('canvas', new Map(blocked ? [['a', wait], ['b', wait]] : []), false, open);
    return null;
  }
  const render = (blocked: boolean) => act(async () => root.render(React.createElement(Monitor, { blocked })));
  await render(true);
  await render(false);
  assert.equal(timers.size, 0);
  await render(true);
  await render(true);
  assert.equal(serial, 2);
  timers.get(2)!();
  assert.equal(warn.mock.calls[0].arguments[0], '2 nodes need attention');
  await render(true);
  assert.equal(serial, 2);
  await render(false);
  await render(true);
  timers.get(3)!();
  assert.equal(warn.mock.callCount(), 2);
});
