/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import { ReactFlowProvider } from '@xyflow/react';
import type { CanvasNodeData } from '@/model/canvas';
import { MOTION_STATIC_MODELS as catalog } from '@/service/canvas/catalog/motion-models';
import { canvasModelLogo } from '../model-logo';
import { ModelNodeCardFields } from '../nodes/model-node-card-fields';
import { ModelNodeCardRun } from '../nodes/model-node-card-run';
import type { ModelNodeCardView } from '../nodes/model-node-card-view';
import { motionDefaults, sidebarCategory } from './motion-options';

test('all motion cards use catalog defaults, price-free Run and Re-run labels and bilingual video-only controls', async () => {
  const dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true });
  Object.assign(globalThis, { React, window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, InputEvent: dom.window.InputEvent, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  try {
    assert.equal(catalog.length, 7);
    for (const spec of catalog) {
      assert.equal(sidebarCategory(spec), 'motion-graphics');
      assert.ok(canvasModelLogo(spec.providerModelId));
      const video = spec.output.type === 'video';
      const data = motionDefaults(spec);
      assert.equal(data.durationSeconds, video ? 5 : undefined);
      assert.equal(data.resolution, video ? '720p' : '2k');
      data.prompt = 'Title';
      const toolParams = { ...data.toolParams, motionScene: {}, motionLocal: true };
      data.toolParams = toolParams;
      let patch: Partial<CanvasNodeData> = {};
      const view = { id: 'n', nodes: [{ id: 'n', data }], data, spec, catalog, toolParams, durationSeconds: data.durationSeconds,
        edges: [{ target: 'n', targetHandle: 'refImages', source: 'm' }], incomingByHandle: new Map(),
        promptPort: spec.inputs[0], templateVars: [], canRun: true, pendingOutfits: [], missingRequiredLabels: [],
        onUpdateNodeData: (_: string, next: Partial<CanvasNodeData>) => { patch = next; } } as unknown as ModelNodeCardView;
      for (const isZh of [false, true]) {
        for (const isRerun of [false, true]) {
          await act(async () => root.render(<ReactFlowProvider><ModelNodeCardFields {...view} isZh={isZh} /><ModelNodeCardRun {...view} isZh={isZh} isRerun={isRerun} /></ReactFlowProvider>));
          const label = isRerun ? (isZh ? '重新執行' : 'Re-run') : (isZh ? '執行' : 'Run');
          assert.ok(Array.from(document.querySelectorAll('button')).some(button => button.textContent === label));
          assert.doesNotMatch(document.body.textContent ?? '', /\$|USD/);
        }
        assert.equal(!!document.querySelector('input[type="range"][min="1"][max="30"]'), video);
        assert.equal(!!document.querySelector('option[value="60"]'), video);
        assert.equal(!!document.querySelector('option[value="reel"]'), spec.id === 'scro:hyperframes');
        if (spec.id === 'scro:hyperframes') {
          const updates: [string, unknown][] = [];
          const reelView = {...view, toolParams:{...toolParams,motionMode:'reel'}, updateToolParam:(key:string,value:unknown)=>updates.push([key,value])};
          await act(async()=>root.render(<ReactFlowProvider><ModelNodeCardFields {...reelView} isZh={isZh} /></ReactFlowProvider>));
          const bpm = document.querySelector<HTMLInputElement>('input[type="number"][min="40"][max="240"]')!;
          assert.equal(bpm.value,'120');
          const mode=document.querySelector<HTMLOptionElement>('option[value="reel"]')!.parentElement as HTMLSelectElement;
          await act(async()=>{mode.value='standard';mode.dispatchEvent(new dom.window.Event('change',{bubbles:true}));});
          assert.deepEqual(updates,[['motionMode','standard']]);
          await act(async()=>root.render(<ReactFlowProvider><ModelNodeCardFields {...view} isZh={isZh} /><ModelNodeCardRun {...view} isZh={isZh} /></ReactFlowProvider>));
        }
        assert.equal(!!document.querySelector('option[value="donut"]'), spec.id === 'scro:animated-chart');
        assert.equal(!!document.querySelector('option[value="typewriter"]'), spec.id === 'scro:kinetic-text');
        assert.ok(document.body.textContent?.includes(isZh ? '使用 AI 編輯' : 'Edit with AI'));
      }
      const edit = document.querySelector<HTMLTextAreaElement>('fieldset textarea[rows="2"]')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value')!.set!.call(edit, spec.name);
        edit.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      });
      assert.deepEqual(patch.toolParams, { ...toolParams, motionEdit: spec.name, motionLocal: false });
    }
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
