import test from 'node:test';
import assert from 'node:assert/strict';
import { flowPatch } from './flow-patch';

test('a new text result reaches the preview once without reverting subsequent local edits', () => {
  const done = flowPatch([{id:'copy',type:'model',data:{status:'completed',outputUrl:'new.txt',outputKind:'text',text:'new copy',lastJobId:'abc'}}]);
  const nodes = [{id:'copy',data:{text:'old copy',outputUrl:'old.txt',lastJobId:'abc'}}];
  const next = done.nodes(nodes);
  assert.equal(next[0].data.text,'new copy');
  next[0].data.text = 'edited';
  assert.equal(done.nodes(next)[0].data.text,'edited');
});

test('polls update busy targets only and preserve identical snapshots', () => {
  const nodes = [{id:'a',data:{prompt:'local'}},{id:'b',data:{}}];
  const edges = [{target:'a'}, {target:'b'}];
  const poll = () => flowPatch([{id:'a',type:'model', data:{prompt:'remote',status:'running',outputMeta:{url:'preview',width:400}}}]);
  const next = poll().nodes(nodes);
  const wires = poll().edges(edges);
  assert.equal(next[0].data.prompt,'local');
  assert.equal(next[1],nodes[1]);
  assert.equal(wires[1],edges[1]);
  assert.deepEqual(wires[0],{target:'a',animated:true});
  assert.equal(poll().nodes(next),next);
  assert.equal(poll().edges(wires),wires);
  const done = flowPatch([{id:'a',type:'model',data:{status:'completed',outputUrl:'new'}}]);
  assert.deepEqual(done.edges(wires)[0],{target:'a',animated:false});
  assert.notEqual(done.nodes(next),next);
});
