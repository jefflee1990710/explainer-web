import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement,act } from 'react';
import { createRequire } from 'node:module';
import { CanvasRightRail } from '../canvas-right-rail';
import { ScdlEditorPanel } from './scdl-editor-panel';
import type { CanvasAgentGraph } from '@/model/canvas-agent';
const {JSDOM}=createRequire(import.meta.url)('jsdom');
test('drawer captures a private copy and appends once without sharing',async()=>{
  const dom=new JSDOM('<div id="root"></div>');
  Object.assign(globalThis,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true});
  const {createRoot}=await import('react-dom/client');
  const root=createRoot(document.querySelector('#root')!);
  const graph: CanvasAgentGraph={nodes:[{type:'prompt',id:'a',position:{x:0,y:0},data:{text:'hi'}}],edges:[]};
  const calls: CanvasAgentGraph[]=[];
  const click=async(label:string)=>{const button=Array.from(document.querySelectorAll('button')).find(b=>b.textContent===label);assert.ok(button,label);await act(async()=>{button.click();});};
  try {
    let drawer:string|null=null;
    await act(()=>root.render(createElement(CanvasRightRail,{active:null,select:id=>{drawer=id;},unread:0,isZh:false})));
    await act(()=>document.querySelector<HTMLButtonElement>('[aria-label="Workflows"]')?.click());
    assert.equal(drawer,'workflows');
    await act(()=>root.render(createElement(ScdlEditorPanel,{graph,drawerOpen:drawer==='workflows',models:[],read:()=>graph,apply:(_,g)=>calls.push(g),isZh:false,busy:false})));
    await click('Workflows'); await click('Capture');
    assert.equal(calls.length,0);
    await click('Append to canvas');
    assert.equal(calls.length,1);
    assert.equal(calls[0].nodes[1].data.text,'hi');
    graph.nodes[0].data.text='{{name}} {{amount:number}} {{enabled:boolean}}';
    await click('Capture');
    assert.ok(document.querySelector('input[type="number"]'));
    assert.ok(document.querySelector('label select'));
    await click('Append to canvas');
    assert.equal(calls.length,1);
    await act(()=>document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
    const csv=document.querySelector<HTMLTextAreaElement>('fieldset textarea')!;
    await act(()=>{
      Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype,'value')!.set!.call(csv,'name,amount,enabled\nfirst,1,false\nsecond,2,true');
      csv.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    });
    assert.match(document.body.textContent!,/2 copies/);
    await click('Append sample first');
    assert.equal(calls[1].nodes[1].data.text,'first 1 false');
    assert.doesNotMatch(csv.value,/first/);
    await click('Append to canvas');
    assert.equal(calls[2].nodes[1].data.text,'second 2 true');
  } finally {await act(()=>root.unmount());dom.window.close();}
});
