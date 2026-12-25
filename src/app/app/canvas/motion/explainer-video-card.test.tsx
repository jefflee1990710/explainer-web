/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import type { CanvasNodeData } from '@/model/canvas';
import { SCRO_STATIC_MODELS } from '@/service/canvas/catalog/scro-models';
import { EXPLAINER_VIDEO_ID, isMotionTool, sidebarCategory } from './motion-options';
import { canvasModelLogo } from '../model-logo';

async function mount() {
  const dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true, url: 'https://localhost/' });
  const { window } = dom;
  Object.assign(globalThis, { React, window, document: window.document, HTMLElement: window.HTMLElement,
    Element: window.Element, InputEvent: window.InputEvent, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  // Bypass React's value tracker just as a native edit would.
  async function input(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value);
      el.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
  }
  return { root, input, close: async () => { await act(async () => root.unmount()); window.close(); } };
}

test('toolbox search excludes all old directors but lists the planner in Motion Graphics', async t => {
  const { root, input, close } = await mount();
  t.after(close);
  const { CanvasSidebar } = await import('../canvas-sidebar');
  const spec = SCRO_STATIC_MODELS.find(model => model.id === EXPLAINER_VIDEO_ID)!;
  assert.equal(sidebarCategory(spec), 'motion-graphics');
  assert.equal(isMotionTool(spec.id), false);
  assert.ok(canvasModelLogo(spec.providerModelId));
  const models = [spec, ...['talking-head', 'explainer', 'swap', 'teleport'].map(providerModelId =>
    ({ ...spec, id: `scro:${providerModelId}`, providerModelId, name: 'Explainer Director' }))];
  const noop = () => {};
  const props = { models, locale: 'en', assets: { characters: [], outfits: [], products: [], recentOutputs: [], characterOptions: [] },
    creditUsd: 0, subscribed: false, isUploading: false, isRefreshingModels: false, onAddModel: noop, onAddAsset: noop,
    onAddPromptNode: noop, onAddSettingsNode: noop, onUploadFiles: noop, onRefreshModels: noop, onCharacterCreated: noop };
  await act(async () => root.render(<CanvasSidebar {...props} />));
  assert.doesNotMatch(document.body.innerHTML, /Director workflows|aria-label="Director"/);
  const search = document.querySelector<HTMLInputElement>('input[placeholder="Search nodes…"]')!;
  await input(search, 'explainer');
  assert.match(document.body.textContent!, /Motion Graphics/i);
  assert.equal(document.querySelectorAll('[data-canvas-pick]').length, 1);
  await input(search, 'director');
  assert.equal(document.querySelectorAll('[data-canvas-pick]').length, 0);
});

test('planner edits inline, preserves numeric settings, and only builds when ready', async t => {
  const { root, input, close } = await mount();
  t.after(close);
  const { ExplainerVideoCard } = await import('./explainer-video-card');
  const { CanvasNodeActionsContext } = await import('../nodes/port-colors');
  const context = { nodes: [], locale: 'en' } as unknown as React.ContextType<typeof CanvasNodeActionsContext>;
  let patch: Partial<CanvasNodeData> = {};
  const changes: Record<string, unknown> = {};
  let plans = 0;
  const render = (prompt: string, isZh = false, isBusy = false) => act(async () => root.render(
    <CanvasNodeActionsContext.Provider value={context}>
      <ExplainerVideoCard id="plan" data={{ prompt, modelId: EXPLAINER_VIDEO_ID }} selected={false} isZh={isZh}
        isBusy={isBusy} isFlowRunning={false} onDeleteNode={() => {}} onUpdateNodeData={(_, data) => { patch = data; }}
        updateToolParam={(key, value) => { changes[key] = value; }} onPlan={() => { plans++; }} />
    </CanvasNodeActionsContext.Provider>));
  await render(' ');
  const build = Array.from(document.querySelectorAll('button')).find(el => el.textContent === 'Build editable workflow')!;
  assert.equal(build.disabled, true);
  assert.doesNotMatch(document.body.textContent!, /Run|USD|\$/);
  const controls = document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[name]');
  assert.deepEqual(Object.fromEntries(Array.from(controls, el => [el.name, el.value])), {
    style: 'motion', duration: '30', aspectRatio: '9:16', language: 'en', voice: 'bella', speed: '1.2', captions: 'active-word',
  });
  await input(document.querySelector('textarea')!, '海洋');
  assert.deepEqual(patch, { prompt: '海洋' });
  await render('海洋');
  const duration = document.querySelector<HTMLSelectElement>('[name="duration"]')!;
  await act(async () => { duration.value = '45'; duration.dispatchEvent(new window.Event('change', { bubbles: true })); });
  await input(document.querySelector<HTMLInputElement>('[name="speed"]')!, '1.35');
  assert.deepEqual(changes, { duration: 45, speed: 1.35 });
  await act(async () => build.click());
  assert.equal(plans, 1);
  await render('海洋', true, true);
  assert.equal(build.disabled, true);
  assert.match(build.textContent!, /正在建立工作流程/);
});
