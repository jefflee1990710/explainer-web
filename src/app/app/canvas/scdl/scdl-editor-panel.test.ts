import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement,act} from 'react';
// React DOM must initialize after the test window exists.
import {createRequire} from 'node:module';
import {ScdlEditorPanel} from './scdl-editor-panel';
import {encodeScdl} from '@/service/canvas/core/scdl/codec';
import type {CanvasAgentGraph} from '@/model/canvas-agent';
const {JSDOM}=createRequire(import.meta.url)('jsdom');
test('closed by default, invalid draft is isolated, valid edit applies once, external edits conflict',async()=>{
 const dom=new JSDOM('<div id="root"></div>');Object.assign(globalThis,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true});const {createRoot}=await import('react-dom/client');const root=createRoot(document.querySelector('#root')!);let graph:CanvasAgentGraph={nodes:[],edges:[],groups:[]},calls=0;
 const render=()=>root.render(createElement(ScdlEditorPanel,{graph,read:()=>graph,apply:(_,g)=>{graph=g;calls++;render()},models:[],isZh:false,busy:false}));await act(render);assert.equal(document.querySelector('textarea'),null);await act(()=>document.querySelector('button')!.click());const box=document.querySelector('textarea')!;
 // Drive React's change event through its native setter, preserving controlled state.
 const edit=async(value:string)=>{await act(()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype,'value')!.set!.call(box,value);box.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});await act(()=>new Promise<void>(r=>setTimeout(r,700)))};
 try{await edit('<broken>');assert.equal(calls,0);assert.ok(document.querySelector('[role=alert]'));const valid={...graph,nodes:[{id:'note',type:'prompt' as const,position:{x:0,y:0},data:{text:'story'}}]};await edit(encodeScdl(valid));assert.equal(calls,1);await edit('<invalid>');graph={...valid,nodes:[]};await act(render);assert.match(document.querySelector('[role=alert]')!.textContent!,/Canvas changed/);assert.equal(calls,1)}finally{await act(()=>root.unmount());dom.window.close()}
});
