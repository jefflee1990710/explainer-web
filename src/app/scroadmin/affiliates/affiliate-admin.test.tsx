import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom is installed without declarations.
import { JSDOM } from 'jsdom';
import { BASIC_AFFILIATE_PLAN } from '@/model/affiliate-plan';

test('assign and downgrade directly from Plan, keeping access, and inspect plan rates', async () => {
  const { window } = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true });
  Object.assign(globalThis, { React, window, self: window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: window.requestAnimationFrame, cancelAnimationFrame: window.cancelAnimationFrame, getComputedStyle: window.getComputedStyle });
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const saves: unknown[] = [];
  const actions = require.resolve('@/presentation/actions/affiliate-admin');
  require.cache[actions] = { loaded: true, exports: { saveAffiliateUserAction: async (input: unknown) => { saves.push(input); return { ok: true }; } } } as NodeModule;
  const nav = require.resolve('next/navigation');
  require.cache[nav] = { loaded: true, exports: { useRouter: () => ({ refresh() {} }) } } as NodeModule;
  const { AffiliateAdmin } = await import('./affiliate-admin');
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  const plans = [BASIC_AFFILIATE_PLAN, { ...BASIC_AFFILIATE_PLAN, id: 'growth', name: 'Growth', version: 2 }];
  try {
    for (const [planId, next] of [['basic', 'growth'], ['growth', 'basic']]) {
      const user = { id: 'u', email: 'a@example.org', name: 'A', code: undefined, enabled: true, planId, pendingCents: 100, paidCents: 0, lifetimeEarnedCents: 100 };
      await act(async () => root.render(<AffiliateAdmin query="" data={{ users: [user], plans }} />));
      assert.equal(document.querySelectorAll('thead th').length, 6);
      await act(async () => document.querySelector<HTMLButtonElement>('tbody button')!.click());
      const select = document.querySelector('dialog[open] select') as HTMLSelectElement;
      assert.equal(select.value, planId);
      await act(async () => { select.value = next; select.dispatchEvent(new window.Event('change', { bubbles: true })); });
      await act(async () => { document.querySelector('dialog form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); });
      assert.deepEqual(saves.at(-1), { userId: 'u', enabled: true, planId: next });
    }
    await act(async () => { document.querySelectorAll('[role=tab]')[1].dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })); });
    assert.match(document.querySelector('tbody')!.textContent!, /Basic.*4%.*0.75%.*0.25%.*Growth/);
  } finally { await act(async () => root.unmount()); window.close(); }
});
