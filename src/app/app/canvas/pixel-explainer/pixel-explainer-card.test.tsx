/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import type { CanvasNode, CanvasNodeData } from '@/model/canvas';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { pixelStep, type PixelApproval } from '@/service/canvas/core/pixel-explainer/graph';
import { readPixelSettings } from '@/service/canvas/core/pixel-explainer/plan';
import { finish, sampleBuild, sampleDraft } from '@/service/canvas/core/pixel-explainer/plan.fixture';

test('8-bit card plans, edits, approves the shown price and shows results', async t => {
  const { window } = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true, url: 'https://localhost/' });
  Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement,
    Element: window.Element, InputEvent: window.InputEvent, IS_REACT_ACT_ENVIRONMENT: true });
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const { createRoot } = await import('react-dom/client');
  const { PixelExplainerCard } = await import('./pixel-explainer-card');
  const { CanvasNodeActionsContext } = await import('../nodes/port-colors');
  const { I18nProvider } = await import('@/presentation/components/i18n-provider');
  const root = createRoot(document.getElementById('root')!);
  t.after(async () => { await act(async () => root.unmount()); window.close(); });

  let data: CanvasNodeData = { modelId: 'scro:pixel-explainer', prompt: '' };
  let nodes: CanvasNode[] = [];
  const runs: PixelApproval[] = [];
  let plans = 0, measured = 0;
  const actions = { plan: async () => { plans++; return 'Try another topic'; }, suggest: async () => [{ title: 'Zippers', idea: 'Why they hold.', turn: 'A pin.' }],
    run: async (_: string, a: PixelApproval) => { runs.push(a); return undefined; }, measure: async () => { measured++; return undefined; }, groupOpen: () => false, toggleGroup: () => {} };
  const render = (readOnly = false) => act(async () => root.render(<I18nProvider initialLocale="en"><CanvasNodeActionsContext.Provider value={{ nodes, edges: [], catalog: STATIC_CANVAS_MODELS,
    locale: 'en', projectTitle: 'P', readOnly, pixelExplainer: readOnly ? undefined : actions, onOpenLightbox: () => {} } as unknown as React.ContextType<typeof CanvasNodeActionsContext>}>
    <PixelExplainerCard id="card" data={data} selected={false} isZh={false} onDeleteNode={() => {}} onUpdateNodeData={(_, patch) => { data = { ...data, ...patch }; }} />
  </CanvasNodeActionsContext.Provider></I18nProvider>));
  const button = (text: string) => Array.from(document.querySelectorAll('button')).find(b => b.textContent!.includes(text));
  const click = async (text: string) => { const b = button(text); assert.ok(b, text); await act(async () => b.click()); await render(); };

  await render();
  assert.ok(button('Plan storyboard')!.disabled);
  await click('Suggest topics');
  await click('Zippers');
  assert.match(data.prompt!, /Zippers\nWhy they hold/);
  await click('Plan storyboard');
  assert.equal(plans, 1);
  assert.equal(document.querySelector('[role=alert]')!.textContent, 'Try another topic');

  const draft = sampleDraft();
  data = { ...data, prompt: draft.brief.topic, toolParams: { pixel: draft } };
  await render();
  assert.doesNotMatch(document.body.textContent!, /brief changed/);
  await click('View & edit storyboard');
  assert.match(document.querySelector('dialog')!.textContent!, /free text storyboard/);
  await click('Why would anyone');
  assert.match((data.toolParams!.pixel as typeof draft).plan.scenes[0]!.shots[0]!.narration, /Why would anyone/);
  await click('Generate images & narration');
  assert.equal(document.querySelector('dialog'), null);
  assert.equal(runs[0]!.stage, 'preview');
  assert.equal(runs[0]!.count, 8);

  const first = pixelStep({ nodes: [], edges: [] }, draft, readPixelSettings(data), sampleBuild, STATIC_CANVAS_MODELS, false)!;
  nodes = finish(first.sync.nodes, first.quote.ids);
  data = { ...data, toolParams: { pixel: { ...draft, build: first.sync.build } } };
  await render();
  assert.equal(document.querySelectorAll('img').length, 4);
  assert.match(button('Generate video')!.textContent!, /\$1\.836/);
  await click('View & edit storyboard');
  assert.match(document.querySelector('dialog')!.textContent!, /reference only/);
  await click('Redraw storyboard');
  assert.deepEqual(runs[1], { stage: 'preview', count: 1, usd: 0.027, rerun: 'px-test-s1-board' });

  const ready = nodes;
  nodes = nodes.map(n => ({ ...n, data: { ...n.data, outputMeta: undefined } }));
  await render();
  assert.equal(measured, 1);
  assert.ok(button('Read narration length'));

  const second = pixelStep({ nodes: ready, edges: [] }, draft, readPixelSettings(data), first.sync.build, STATIC_CANVAS_MODELS, false)!;
  data = { ...data, toolParams: { pixel: { ...draft, build: second.sync.build } } };
  nodes = second.sync.nodes.map(n => n.id.endsWith('video') ? { ...n, data: { ...n.data, status: 'running' as const } } : n);
  await render();
  assert.match(document.body.textContent!, /8 of 11 steps done/);
  nodes = second.sync.nodes.map(n => n.id.endsWith('video') ? { ...n, data: { ...n.data, status: 'failed' as const, lastError: 'Boom' } } : n);
  await render();
  assert.match(document.querySelector('[role=alert]')!.textContent!, /Scene 1/);
  nodes = finish(second.sync.nodes, second.quote.ids);
  await render(true);
  assert.ok(document.querySelector('video'));
  assert.ok(button('View storyboard'));
});
