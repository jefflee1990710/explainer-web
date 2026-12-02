import test from 'node:test';import assert from 'node:assert/strict';import {validateScdlGraph} from './validate';
const p={id:'p',type:'prompt' as const,position:{x:0,y:0},data:{}};
test('empty prompt remains editable; duplicate IDs and dangling final connection fail',()=>{const g={nodes:[p],edges:[],groups:[]};validateScdlGraph(g,[]);assert.throws(()=>validateScdlGraph({...g,nodes:[p,p]},[]));assert.throws(()=>validateScdlGraph({...g,edges:[{id:'last',source:'p',sourceHandle:'output',target:'missing',targetHandle:'prompt'}]},[]),/last/)});
