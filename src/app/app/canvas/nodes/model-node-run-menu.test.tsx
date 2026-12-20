/* eslint-disable @typescript-eslint/no-restricted-imports */
import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom has no declarations here.
import { JSDOM } from 'jsdom';
import type { CanvasNodeActionsContextValue } from './port-colors';

test('hover, keyboard and touch distinguish single run from previewing all upstream', async () => {
  const dom = new JSDOM('<div id="root"></div>', {pretendToBeVisual:true});
  Object.assign(globalThis, {window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true});
  const {createRoot} = await import('react-dom/client');
  const {CanvasNodeActionsContext} = await import('./port-colors');
  const {ModelNodeRunMenu} = await import('./model-node-run-menu');
  const root=createRoot(document.getElementById('root')!);
  const calls:string[]=[];
  const run=()=>calls.push('run');
  const ctx={nodes:['a','b','c'].map(id=>({id,type:'model',data:{}})),edges:[{source:'a',target:'b'},{source:'b',target:'c'}],
    outdatedNodes:new Map([['a','inputs']]),onRunUpstream:(id:string)=>calls.push(id)} as unknown as CanvasNodeActionsContextValue;
  const render=(isZh=false,disabled=false,blocked=false)=>act(async()=>root.render(<CanvasNodeActionsContext.Provider value={ctx}>
    <ModelNodeRunMenu id="c" isZh={isZh} disabled={blocked} singleDisabled={disabled} onRun={run}><button onClick={run}>Run</button></ModelNodeRunMenu>
  </CanvasNodeActionsContext.Provider>));
  const buttons=()=>Array.from(document.querySelectorAll('button'));
  try {
    await render();
    await act(async()=>{buttons()[0].dispatchEvent(new dom.window.MouseEvent('mouseover',{bubbles:true}));});
    assert.match(document.body.textContent!,/Run this node only.*Run with outdated upstream \(2\)/);
    await act(async()=>buttons()[2].click());
    assert.deepEqual(calls,['run']);
    await render(true);
    await act(async()=>buttons()[1].click());
    assert.match(document.body.textContent!,/只執行此節點/);
    await act(async()=>buttons()[3].click());
    assert.deepEqual(calls,['run','c']);
    await act(async()=>buttons()[0].focus());
    assert.equal(buttons().length,4);
    await act(async()=>{buttons()[0].dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});
    assert.equal(buttons().length,2);
    await act(async()=>buttons()[0].click());
    assert.deepEqual(calls,['run','c','run']);
    ctx.nodes[1].data.status='idle';
    await render(false,true);
    assert.equal(buttons().length,2);
    await act(async()=>buttons()[1].click());
    assert.equal(buttons()[2].disabled,true);
    assert.equal(buttons()[3].disabled,false);
    await render(false,true,true);
    assert.equal(buttons().length,1);
  } finally { await act(async()=>root.unmount()); dom.window.close(); }
});
