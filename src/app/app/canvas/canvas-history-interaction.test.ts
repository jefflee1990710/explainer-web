import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error jsdom is installed without optional type declarations.
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

// Run with --experimental-test-module-mocks; actions are isolated from auth and Mongo.
test('history drawer focuses close, pages, opens details, refreshes and closes by Escape', {skip:typeof mock.module !== 'function' && 'Run with --experimental-test-module-mocks'}, async () => {
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test'});
 Object.defineProperty(globalThis,'window',{value:dom.window,configurable:true});
 Object.defineProperty(globalThis,'document',{value:dom.window.document,configurable:true});
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
 const calls:(number|undefined)[]=[];
 const row=(version:number)=>({version,createdAt:'2026-12-14T00:00:00Z',actor:null,source:'manual',counts:{added:0,changed:1,removed:0}});
 const actions=mock.module('@/presentation/actions/canvas-history',{namedExports:{
  listCanvasRevisionsAction:async(_id:string,before?:number)=>{calls.push(before);return {revisions:[row(before?1:2)],nextBefore:before?null:2,currentVersion:2};},
  getCanvasRevisionAction:async(_id:string,version:number)=>({...row(version),detailsTruncated:version===1,changes:version===1?[]:[{path:'title',kind:'changed',before:'Previous title',after:'New title'}]}),
 }});
 const {CanvasHistoryPanel}=await import('./canvas-history-panel');
 const root=createRoot(document.getElementById('root')!);let closed=0;
 const render=async(refreshKey:string)=>{await act(async()=>{root.render(React.createElement(CanvasHistoryPanel,{canvasId:'isolated',isZh:false,refreshKey,onClose:()=>{closed++;}}));});await act(async()=>{await new Promise(resolve=>setTimeout(resolve,15));});};
 const button=(text:string)=>Array.from(document.querySelectorAll('button')).find(el=>el.textContent?.includes(text))!;
 const click=async(el:HTMLElement)=>{assert.ok(el);await act(async()=>el.click());};
 try {
  await render('first');assert.equal(document.activeElement?.getAttribute('aria-label'),'Close history');assert.equal(calls.length,1);
  await click(button('Load more'));assert.deepEqual(calls,[undefined,2]);assert.ok(button('V1'));
  await click(button('V2'));assert.equal(button('V2').getAttribute('aria-expanded'),'true');assert.match(document.body.textContent!,/Previous title/);
  assert.match(document.body.textContent!,/Canvas title/);assert.match(document.body.textContent!,/Collaborator/);
  await click(button('V1'));assert.match(document.body.textContent!,/Changes are too large/);assert.doesNotMatch(document.body.textContent!,/baseline when history began/);
  await render('first');assert.equal(calls.length,2);
  await render('committed');assert.equal(calls.length,3);
  await click(button('Refresh'));assert.equal(calls.length,4);
  await act(async()=>document.querySelector('aside')!.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true})));assert.equal(closed,1);
 } finally {await act(async()=>root.unmount());actions.restore();dom.window.close();}
});
