import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeScdl, decodeScdl} from './codec';
const graph = {nodes:[{id:'p',type:'prompt' as const,position:{x:-1,y:3},data:{text:'  <hello> & 香港\n',toolParams:{a:[null,1,false,'']}}}],edges:[],groups:[]};
test('round-trip preserves typed settings and literal prompt whitespace',()=>{assert.deepEqual(decodeScdl(encodeScdl(graph)),graph)});
test('rejects malformed, unsafe, unsupported and partial documents',()=>{for(const xml of ['<', '<!DOCTYPE x><x/>', '<scro-canvas version="2"/>','<scro-canvas version="1"><nodes/></scro-canvas>'])assert.throws(()=>decodeScdl(xml))});
test('runtime output never travels in XML',()=>assert.ok(!encodeScdl({...graph,nodes:[{...graph.nodes[0],data:{...graph.nodes[0].data,outputUrl:'secret-preview'}}]}).includes('secret-preview')));
