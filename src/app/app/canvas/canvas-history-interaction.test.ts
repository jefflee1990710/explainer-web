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
 const restores:number[]=[];
 const actions=mock.module('@/presentation/actions/canvas-history',{namedExports:{
  listCanvasRevisionsAction:async(_id:string,before?:number)=>{calls.push(before);return {revisions:[row(before?1:2)],nextBefore:before?null:2,currentVersion:2};},
  previewCanvasRevisionAction:async(_id:string,version:number)=>version===2
    ? {ok:false,reason:'truncated'}
    : {ok:true,view:{version,current:false,title:'Earlier',nodes:[{id:'n',type:'prompt',x:0,y:0,label:'Hook line',detail:'Spoken line'}],edges:[],groups:[]}},
  restoreCanvasRevisionAction:async(_id:string,version:number)=>{restores.push(version);return {ok:true,project:{id:'isolated',title:'Earlier',updatedAt:'2026-12-14T01:00:00Z',nodes:[],edges:[],groups:[],viewport:{x:0,y:0,zoom:1},createdAt:'2026-12-14T00:00:00Z'}};},
 }});
 // Drawer interactions do not need React Flow's CSS or browser layout engine.
 const preview=mock.module('./canvas-history-preview-canvas',{namedExports:{CanvasHistoryPreviewCanvas:({view}:{view:{nodes:{label:string}[]}})=>React.createElement('div',{'data-testid':'history-graph-preview'},view.nodes.map(node=>node.label).join(' '))}});
 const {CanvasHistoryPanel}=await import('./canvas-history-panel');
 const root=createRoot(document.getElementById('root')!);let closed=0;
 const render=async(refreshKey:string)=>{await act(async()=>{root.render(React.createElement(CanvasHistoryPanel,{canvasId:'isolated',isZh:false,refreshKey,onClose:()=>{closed++;}}));});await act(async()=>{await new Promise(resolve=>setTimeout(resolve,15));});};
 const button=(text:string)=>Array.from(document.querySelectorAll('button')).find(el=>el.textContent?.includes(text))!;
 const click=async(el:Element)=>{assert.ok(el);await act(async()=>{(el as HTMLElement).click();});};
 try {
  await render('first');assert.equal(document.activeElement?.getAttribute('aria-label'),'Close history');assert.equal(calls.length,1);
  await click(button('Load more'));assert.deepEqual(calls,[undefined,2]);assert.ok(button('V1'));
  assert.match(document.body.textContent!,/Collaborator/);
  await click(button('V2'));await act(async()=>{await new Promise(resolve=>setTimeout(resolve,20));});
  assert.match(document.body.textContent!,/incomplete/);assert.equal(document.querySelector('button[aria-label="Apply version"]'),null);
  assert.doesNotMatch(document.body.textContent!,/Previous title/);
  await click(document.querySelector('button[aria-label="Close version preview"]')!);
  await click(button('V1'));await act(async()=>{await new Promise(resolve=>setTimeout(resolve,20));});
  assert.match(document.body.textContent!,/Hook line/);assert.equal(restores.length,0);
  await click(document.querySelector('button[aria-label="Apply version"]')!);assert.match(document.body.textContent!,/newer canvas content/i);assert.equal(restores.length,0);
  await click(document.querySelector('button[aria-label="Continue"]')!);assert.match(document.body.textContent!,/Confirm again/);assert.equal(restores.length,0);
  await click(document.querySelector('button[aria-label="Confirm apply"]')!);await act(async()=>{await new Promise(resolve=>setTimeout(resolve,20));});
  assert.deepEqual(restores,[1]);
  await render('first');assert.equal(calls.length,2);
  await render('committed');assert.equal(calls.length,3);
  const refresh=document.querySelector('button[aria-label="Refresh"]')!;assert.equal(refresh.textContent?.trim(),'');
  await click(refresh);assert.equal(calls.length,4);
  await act(async()=>document.querySelector('aside')!.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true})));assert.equal(closed,1);
 } finally {await act(async()=>root.unmount());preview.restore();actions.restore();dom.window.close();}
});
