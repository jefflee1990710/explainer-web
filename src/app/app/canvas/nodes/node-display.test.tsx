// Local React Flow and observer mocks exercise the actual mode control and previews.
/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import { ReactFlowProvider, useReactFlowStoreApi } from '@xyflow/react';
import { I18nProvider } from '@/presentation/components/i18n-provider';
import { withPlanLock } from './director-plan-lock';
import { CanvasTextPreview } from './canvas-text-preview';
import { ModelNodeCardPreview } from './model-node-card-preview';
import type { ModelNodeCardView } from './model-node-card-view';

it('reserves the same output space before and after generation without empty preview actions', () => {
  for (const type of ['image', 'video', 'audio', 'text'] as const) {
    const view = { data: {}, spec: { output: { type } } } as ModelNodeCardView;
    const render = () => new JSDOM(renderToStaticMarkup(
      <I18nProvider><ModelNodeCardPreview {...view} /></I18nProvider>,
    )).window.document.body;
    const empty = render();
    if (type === 'text') {
      assert.equal(empty.childElementCount, 0);
      continue;
    }
    assert.match(empty.textContent ?? '', /No preview yet/);
    assert.equal(empty.querySelector('button, a, img, video, audio'), null);
    const height = empty.firstElementChild?.className.match(/\bh-\[\d+px\]/)?.[0];
    assert.ok(height);
    view.data = { outputUrl: 'result', outputKind: type };
    const ready = render();
    assert.ok(ready.firstElementChild?.classList.contains(height));
    assert.ok(ready.querySelector(type === 'image' ? 'img' : type));
    assert.ok(ready.querySelector('button[title="Expand"]'));
  }
});

it('keeps expanded previews at every zoom and pauses offscreen proxy video', async () => {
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
    assert.equal(rows(), '8');
    await zoom(0.4);
    assert.equal(rows(), '8');
    const video = host.querySelector('video')!;
    assert.equal(video.style.maxHeight, '320px');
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
    await zoom(0.3);
    assert.equal(rows(), '8');
    view.data = { outputKind: 'image', outputUrl: 'image' };
    await act(async () => root.render(<ReactFlowProvider><Card id="node" /></ReactFlowProvider>));
    const image = host.querySelector('img')!;
    assert.equal(image.getAttribute('loading'), 'lazy');
    assert.equal(image.getAttribute('decoding'), 'async');
    assert.equal(image.style.maxHeight, '320px');
    view.data = { outputKind: 'audio', outputUrl: 'audio' };
    await act(async () => root.render(<ReactFlowProvider><Card id="node" /></ReactFlowProvider>));
    assert.equal(host.querySelector('audio')?.preload, 'none');
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
  assert.ok(disconnected);
});
