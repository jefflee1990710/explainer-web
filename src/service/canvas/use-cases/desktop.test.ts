import test from 'node:test';
import assert from 'node:assert/strict';
import { desktopPatch as parse } from './desktop';
import type { CanvasNode } from '@/model/canvas';
const desktopPatch = (current:Parameters<typeof parse>[0],body:unknown)=>parse(current,body,'owner');
const model: CanvasNode = {id:'m',type:'model',position:{x:1,y:2},data:{modelId:'original',status:'running'}};
const prompt: CanvasNode = {id:'p',type:'prompt',position:{x:0,y:0},data:{text:'before',label:'keep'}};
const graph = {nodes:[model,prompt],edges:[]};
const patch = { ...graph, viewport:{x:0,y:0,zoom:1},updatedAt:new Date().toISOString() };
test('desktop edits keep model state and extra prompt fields',()=>{
 const result=desktopPatch(graph,{...patch,nodes:[{...model,data:{}},{...prompt,data:{text:'after'}}]});
 assert.deepEqual(result.nodes[0],model);
 assert.deepEqual(result.nodes[1].data,{text:'after',label:'keep'});
});
test('reject incomplete, duplicate and invalid desktop graphs',()=>{
 for(const nodes of [[model],[model,prompt,prompt]]) assert.throws(()=>desktopPatch(graph,{...patch,nodes}));
 assert.throws(()=>desktopPatch(graph,{...patch,edges:[{id:'e',source:'p',target:'p',sourceHandle:'output',targetHandle:'prompt'}]}));
});

test('desktop groups and typed model connections survive an import without forged receipts',()=>{
 const media:CanvasNode={id:'a',type:'media',position:{x:0,y:0},data:{mediaKind:'image',mediaUrl:'https://test.public.blob.vercel-storage.com/canvas/uploads/owner/source.png'}};
 const nodes=[media,{...model,data:{modelId:'scro:depth-estimation',lastJobId:'fake'}}];
 const edges=[{id:'wire',source:'a',sourceHandle:'output',target:'m',targetHandle:'originalImage'}];
 const groups=[{id:'g',kind:'custom',title:'Shot',color:'lime',memberIds:['a','m']}];
 const body={...patch,nodes,edges,groups};
 const empty={nodes:[],edges:[]};
 const result=desktopPatch(empty,body);
 assert.deepEqual(result.groups,groups);
 assert.equal(result.nodes[1].data.lastJobId,undefined);
 assert.throws(()=>desktopPatch(empty,{...body,groups:[{...groups[0],memberIds:['bad']}]}));
 assert.throws(()=>desktopPatch(empty,{...body,edges:[{...edges[0],targetHandle:'prompt'}]}));
});
