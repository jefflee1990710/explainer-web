// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import assert from 'node:assert/strict';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom is installed without declarations.
import { JSDOM } from 'jsdom';
import { HIGGSFIELD_STATIC_MODELS } from '@/service/canvas/catalog/higgsfield-models';
import { renderToStaticMarkup } from 'react-dom/server';
import { CanvasBudgetDialog } from './canvas-budget-dialog';
import { budgetAmounts, budgetPrompt, reducedScope, terminalBudget, type BudgetRecovery } from './workspace/budget-recovery';
Object.assign(globalThis, { React });

const render = (recovery: BudgetRecovery, isZh = false) => renderToStaticMarkup(<CanvasBudgetDialog recovery={recovery} isZh={isZh} wallet={0.3} onPlan={() => assert.fail()} onClose={() => assert.fail()} />);

test('preflight distinguishes the wallet from a tighter canvas cap, down to fractional cents', () => {
  const issue = { requiredUsd: 0.3001, availableUsd: 1, canvasRemainingUsd: 0.3 };
  const recovery = { issue, ids: ['clip'] };
  assert.deepEqual(budgetAmounts(issue), { limit: 0.3, shortfall: 0.0001 });
  const html = render(recovery);
  for (const label of ['aria-labelledby', 'aria-describedby', '$0.0001', '$1.00', 'No credits were charged', 'Ask AI to reduce cost', '/app/usage', 'Cancel']) assert.ok(html.includes(label), label);
  assert.match(budgetPrompt(recovery, 1, false), /\$0.30 USD.*do not run.*\[node:clip\]/);
  assert.match(render({ ids: [], issue: { ...issue, unbounded: true } }, true), /差額.*未確定.*沒有固定收費上限/);
});

test('only wallet-resolvable workflow blocks open the instrumented top-up dialog', () => {
  const issue = { requiredUsd: 3, availableUsd: 1 };
  const markup = (extra = {}) => renderToStaticMarkup(<CanvasBudgetDialog recovery={{ issue: { ...issue, ...extra }, ids: [] }}
    wallet={1} isZh={false} onPlan={() => {}} onClose={() => {}} onTopup={() => {}} />);
  assert.doesNotMatch(markup(), /href="\/app\/usage"/);
  for (const cap of [{ unbounded: true }, { nodeLimitUsd: 1 }, { canvasRemainingUsd: 2 }]) assert.match(markup(cap), /href="\/app\/usage"/);
});

test('waiting or generic failure is not a budget stop; terminal failure never promises no charge', () => {
  const run = { status: 'failed' as const, currentWave: 1, totalWaves: 3, flowRunId: 'r', failedNodeIds: ['a'], blockedNodeIds: ['b'], creditBlocked: true };
  assert.equal(terminalBudget({ ...run, status: 'running' }), null);
  assert.equal(terminalBudget({ ...run, creditBlocked: false }), null);
  const recovery = terminalBudget(run)!;
  assert.deepEqual(recovery.ids, ['a', 'b']);
  assert.match(render(recovery), /Stopped, not waiting.*may have been charged/);
  assert.doesNotMatch(render(recovery, true), /沒有扣款/);
});

test('a cheaper edit and an accepted retry of the affected scope emit once, not on dismissal', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const events: string[] = [];
  const path = require.resolve('@/presentation/components/analytics/track');
  require.cache[path] = { loaded: true, exports: { track: (name: string) => events.push(name) } } as NodeModule;
  const { useBudgetRecovery } = await import('./workspace/use-budget-recovery');
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  let current!: ReturnType<typeof useBudgetRecovery>;
  function Harness({ seconds }: { seconds: number }) {
    const state = useBudgetRecovery(undefined, [{ type: 'model', id: 'clip', position: { x: 0, y: 0 },
      data: { modelId: HIGGSFIELD_STATIC_MODELS[0].id, durationSeconds: seconds } }], [], HIGGSFIELD_STATIC_MODELS);
    React.useEffect(() => { current = state; });
    return null;
  }
  try {
    await act(async () => root.render(<Harness seconds={8} />));
    await act(async () => { current.handleFailure({ error: 'credit', budgetIssue: { requiredUsd: 3, availableUsd: 2 } }, ['clip']); });
    await act(async () => current.closeBudget());
    assert.deepEqual(events, []);
    await act(async () => root.render(<Harness seconds={5} />));
    current.accepted(['other']);
    assert.deepEqual(events, ['workflow_budget_optimized']);
    current.accepted(['clip']);
    current.accepted(['clip']);
    assert.deepEqual(events, ['workflow_budget_optimized', 'workflow_retry_after_optimization']);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});

test('equal or unpriced scopes cannot establish a reduction', () => {
  assert.equal(reducedScope(12, 12), false);
  assert.equal(reducedScope(12, null), false);
  assert.equal(reducedScope(12, 10), true);
});
