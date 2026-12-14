// Local React Flow and observer mocks exercise the actual mode control and previews.
/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import { ReactFlowProvider, useReactFlowStoreApi } from '@xyflow/react';
import { I18nProvider } from '@/presentation/components/i18n-provider';
import { withPlanLock } from './director-plan-lock';
import { CanvasTextPreview } from './canvas-text-preview';
import { ModelNodeCardPreview } from './model-node-card-preview';
import type { ModelNodeCardView } from './model-node-card-view';

it('zooms between three densities, respects overrides and pauses offscreen proxy video', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  let visibility: (visible: boolean) => void = () => assert.fail('missing observer');
  let disconnected = false;
  class Observer {
    constructor(private callback: IntersectionObserverCallback) {}
    observe(target: Element) {
      visibility = isIntersecting => this.callback([{ target, isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }
    disconnect() { disconnected = true; }
  }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, React, requestAnimationFrame: () => 1, IntersectionObserver: Observer, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const host = document.getElementById('root')!;
  const root = createRoot(host);
  let store!: ReturnType<typeof useReactFlowStoreApi>;
  const view = { data: { outputKind: 'video', outputUrl: 'original', outputMeta: { url: 'original', proxyUrl: 'proxy' } }, spec: { output: { type: 'video' } } } as ModelNodeCardView;
  const Card = withPlanLock(function Card({ id }: { id: string }) {
    store = useReactFlowStoreApi();
    return <div id={id}><CanvasTextPreview value="text" rows={4} /><I18nProvider><ModelNodeCardPreview {...view} /></I18nProvider></div>;
  });
  const zoom = (z: number) => act(async () => { store.viewportStore.setState({ transform: [0, 0, z] }); });
  const rows = () => host.querySelector<HTMLElement>('#node button span')?.style.webkitLineClamp;
  try {
    await act(async () => root.render(<ReactFlowProvider><Card id="node" /></ReactFlowProvider>));
    assert.equal(rows(), '4');
    await zoom(0.4);
    assert.equal(rows(), '1');
    const video = host.querySelector('video')!;
    assert.equal(video.preload, 'none');
    assert.equal(video.getAttribute('src'), 'proxy');
    let pauses = 0;
    video.pause = () => { pauses++; };
    Object.defineProperty(video, 'paused', { value: false });
    await act(async () => visibility(true));
    assert.equal(pauses, 0);
    await act(async () => visibility(false));
    assert.equal(pauses, 1);
    await zoom(1.5);
    assert.equal(rows(), '8');
    const { NodeDisplaySelect } = await import('./node-display-select');
    await act(async () => root.render(<ReactFlowProvider><Card id="node" /><NodeDisplaySelect isZh={false} /></ReactFlowProvider>));
    const select = host.querySelector('select')!;
    const choose = (value: string) => act(async () => {
      select.value = value;
      select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
    await choose('standard');
    await zoom(0.3);
    assert.equal(rows(), '4');
    await choose('auto');
    assert.equal(rows(), '1');
    view.data = { outputKind: 'image', outputUrl: 'image' };
    await choose('expanded');
    const image = host.querySelector('img')!;
    assert.equal(image.getAttribute('loading'), 'lazy');
    assert.equal(image.getAttribute('decoding'), 'async');
    assert.equal(image.style.maxHeight, '320px');
    view.data = { outputKind: 'audio', outputUrl: 'audio' };
    await choose('compact');
    assert.equal(host.querySelector('audio')?.preload, 'none');
    await choose('auto');
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
  assert.ok(disconnected);
});
