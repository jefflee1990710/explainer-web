/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import { ReactFlowProvider } from '@xyflow/react';
import { STYLE_IDS } from '@/model/style-id';
import { StyleTransferSourceFields } from './style-transfer-source-fields';
import { VideoStyleTransferFields } from './video-style-transfer-fields';
import { FfmpegParamFields } from './ffmpeg-param-fields';
import { ModelNodeCardFields } from './model-node-card-fields';
import type { ModelNodeCardView } from './model-node-card-view';

Object.assign(globalThis, { React });

it('shows the selected still on the closed video style button', () => {
  const html = renderToStaticMarkup(<VideoStyleTransferFields id="video" catalog={[]} data={{}} locale="en" isZh={false} disabled toolParams={{ styleId: 'watercolor' }} onUpdateNodeData={() => {}} />);
  assert.match(html, /watercolor-preview.webp/);
});

for (const [modelId, sample] of [['ffmpeg:burn-subtitles', '/text-styles/torn-paper-'], ['ffmpeg:callout', 'data:image/svg+xml']]) {
  it(`previews the default look of ${modelId}`, () => {
    const html = renderToStaticMarkup(<FfmpegParamFields modelId={modelId} isZh={false} toolParams={{}} onToolParam={() => {}} />);
    assert.ok(html.includes(sample));
  });
}

for (const id of ['scro:explainer', 'ffmpeg:transform', 'ffmpeg:color-grade']) {
  it(`renders a visual preview for ${id}`, () => {
    const view = { spec: { id, provider: id.split(':')[0], providerModelId: id, output: {}, presets: [] }, toolParams: {}, data: {}, nodes: [], edges: [], characterOptions: [], templateVars: [] } as unknown as ModelNodeCardView;
    assert.match(renderToStaticMarkup(<ModelNodeCardFields {...view} />), /<img /);
  });
}

it('opens all preset images and commits the canonical style ID on image transfer', async () => {
  const dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, requestAnimationFrame: dom.window.requestAnimationFrame, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  let patch;
  try {
    await act(async () => root.render(<ReactFlowProvider><StyleTransferSourceFields id="node" params={{styleId:'auto'}} update={p => {patch = p;}} isZh disabled={false} wired={false} /></ReactFlowProvider>));
    const trigger = document.querySelector('button');
    assert.ok(trigger?.textContent?.includes('自動'));
    await act(async () => trigger!.click());
    const images = Array.from(document.querySelectorAll<HTMLImageElement>('[role="listbox"] img'));
    for (const id of STYLE_IDS) assert.ok(images.some(image => image.src.endsWith(`/${id}-preview.webp`)), id);
    await act(async () => images.find(image => image.src.endsWith('/ink-manga-preview.webp'))!.closest('button')!.click());
    assert.deepEqual(patch, {styleMode: 'preset', styleId: 'ink-manga'});
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
