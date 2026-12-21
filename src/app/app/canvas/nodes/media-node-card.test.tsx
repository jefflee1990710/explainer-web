/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import React, { act, type ComponentProps } from 'react';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import { ReactFlowProvider, useReactFlowStoreApi } from '@xyflow/react';
import { MediaNodeCard } from './media-node-card';
import { CanvasNodeActionsContext, type CanvasNodeActionsContextValue } from './port-colors';

it('refreshes output handle bounds when an upload finishes on the same node', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost' });
  const frames: FrameRequestCallback[] = [];
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    React, IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (callback: FrameRequestCallback) => frames.push(callback),
  });
  const { createRoot } = await import('react-dom/client');
  const host = document.querySelector<HTMLDivElement>('#root')!;
  const root = createRoot(host);
  const refreshed: string[] = [];
  const actions = {
    locale: 'en', readOnly: true, nodes: [],
    onUpdateNodeData() {}, onDeleteNode() {}, onOpenLightbox() {},
  } as unknown as CanvasNodeActionsContextValue;
  function Card({ ready }: { ready: boolean }) {
    const { optionsStore } = useReactFlowStoreApi();
    optionsStore.setState({
      domNode: host,
      updateNodeInternals: (updates) => {
        if (updates.has('upload') && host.querySelector('.react-flow__handle.source')) refreshed.push('upload');
      },
    });
    const props = {
      id: 'upload', data: ready
        ? { mediaKind: 'image', mediaUrl: 'https://example.com/cup.png' }
        : { mediaKind: 'image', mediaUpload: { phase: 'uploading' } },
    } as ComponentProps<typeof MediaNodeCard>;
    return <div className="react-flow__node" data-id="upload"><MediaNodeCard {...props} /></div>;
  }
  const render = (ready: boolean) => act(async () => root.render(
    <ReactFlowProvider><CanvasNodeActionsContext.Provider value={actions}><Card ready={ready} /></CanvasNodeActionsContext.Provider></ReactFlowProvider>,
  ));
  const flush = () => act(async () => { frames.splice(0).forEach(callback => callback(0)); });
  try {
    await render(false);
    await flush();
    assert.equal(host.querySelector('.react-flow__handle.source'), null);
    refreshed.length = 0;
    await render(true);
    await flush();
    assert.ok(host.querySelector('.react-flow__handle.source'));
    assert.deepEqual(refreshed, ['upload']);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
