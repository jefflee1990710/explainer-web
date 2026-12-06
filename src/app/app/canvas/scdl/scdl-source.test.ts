import test from 'node:test';
import assert from 'node:assert/strict';
import {formattedScdl} from './scdl-source';
import {decodeScdl,encodeScdl} from '@/service/canvas/core/scdl/codec';

test('indent nested fields while preserving meaningful scalar whitespace and XML characters',()=>{
  const graph={nodes:[{id:'note',type:'prompt' as const,position:{x:0,y:1},data:{text:'  <tag> &\n  \r\n'}}],edges:[],groups:[]};
  const result=formattedScdl(graph);
  assert.match(result,/\n {6}<field name="text">\n {8}<string>/);
  assert.equal(encodeScdl(decodeScdl(result)),encodeScdl(graph));
});
