/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom has no declarations in this workspace.
import { JSDOM } from 'jsdom';
import { TEXT_STATIC_MODELS } from '@/service/canvas/catalog/text-models';
import { QuickRunPanel } from './quick-run-panel';

test('missing input blocks generation; preview and cancel never start jobs; confirm submits the entire chain', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, React, IS_REACT_ACT_ENVIRONMENT: true });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  const runs: unknown[] = [];
  const position = { x: 0, y: 0 };
  const render = (mediaUrl?: string) => <QuickRunPanel title="商品廣告" models={[...TEXT_STATIC_MODELS]}
    nodes={[{id:'upload',type:'media',position,data:{mediaUrl,mediaKind:'image'}},
      {id:'script',type:'model',position,data:{label:'鏡頭描述',modelId:TEXT_STATIC_MODELS[0].id}},
      {id:'film',type:'model',position,data:{label:'產品廣告',modelId:TEXT_STATIC_MODELS[0].id}}]}
    edges={[{id:'1',source:'upload',target:'script',sourceHandle:'output',targetHandle:'refImages'},
      {id:'2',source:'script',target:'film',sourceHandle:'output',targetHandle:'prompt'}]}
    busy={false} running={false} uploading={false} saveStatus="saved" outdated={new Map()}
    onRun={(...args) => runs.push(args)} onStop={()=>{}} setUploading={()=>{}} onBack={()=>{}} onFull={()=>{}} onChange={()=>{}} />;
  const button = (name: string) => Array.from(document.querySelectorAll('button')).find(b => b.textContent === name)!;
  try {
    await act(async () => root.render(render()));
    assert.equal(button('查看報價並生成').disabled, true);
    await act(async () => root.render(render('https://example.com/local.png')));
    await act(async () => button('查看報價並生成').click());
    assert.match(document.querySelector('dialog')!.textContent!, /鏡頭描述.*產品廣告/);
    await act(async () => button('取消').click());
    assert.deepEqual(runs, []);
    await act(async () => button('查看報價並生成').click());
    await act(async () => button('確認執行').click());
    assert.deepEqual(runs, [[['script','film'],false]]);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
