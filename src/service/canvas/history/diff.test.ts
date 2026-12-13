import assert from 'node:assert/strict';
import test from 'node:test';
import { historyDiff, historySnapshot } from './diff';
const base = { title: 'Canvas', nodes: [{ id: 'n', type: 'prompt', position: { x: 0, y: 0 }, data: { text: 'old' } }], edges: [], groups: [] };
test('history ignores viewport, runtime metadata, grants and private messages', () => {
 const noisy = { ...base, viewport: { x: 42 }, resourceGrants: ['secret'], agentUndo: { secret: true }, nodes: [{ ...base.nodes[0], data: { ...base.nodes[0].data, status: 'running', lastJobId: 'secret', outputMeta: { url: 'secret' }, toolParams: { apiKey: 'secret' } } }] };
 assert.deepEqual(historyDiff(base, noisy), []);
 assert.ok(!JSON.stringify(historySnapshot(noisy)).includes('secret'));
});
test('history strips signed URL credentials and nested private conversations', () => {
 const snapshot=historySnapshot({...base,nodes:[{...base.nodes[0],data:{mediaUrl:'https://example.com/file?token=secret#secret',toolParams:{messages:[{text:'secret'}],chatHistory:'secret'}}}]});
 assert.ok(!JSON.stringify(snapshot).includes('secret'));
});
test('history reports actual field values, additions, removals and ordering', () => {
 const after = { ...base, nodes: [{ ...base.nodes[0], position: { x: 8, y: 0 }, data: { text: 'new' } }] };
 const diff = historyDiff(base, after);
 assert.ok(diff.some(d => d.path === 'nodes.n.data.text' && d.before === 'old' && d.after === 'new'));
 assert.ok(diff.some(d => d.path === 'nodes.n.position.x' && d.after === 8));
 assert.equal(historyDiff(base, { ...base, nodes: [] })[0].kind, 'removed');
 assert.equal(historyDiff({ ...base, nodes: [] }, base)[0].kind, 'added');
});
