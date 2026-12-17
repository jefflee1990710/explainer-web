import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasNode } from '@/model/canvas';
import { canvasAgentModel } from '@/service/canvas-agent/model';
import { suggestPlaza } from './plaza-ai';

const id = '123456789012345678901234';
const position = { x: 0, y: 0 };
const nodes: CanvasNode[] = [
  { id: 'private-source', type: 'prompt', position, data: { text: 'Moon https://private.test/image data:image/png;base64,private blob:private' } },
  { id: 'private-target', type: 'model', position, data: { label: 'Movie', prompt: 'Pan slowly', outputUrl: 'private-output', toolParams: { messages: ['private-chat'] } } },
  { id: 'private-upload', type: 'media', position, data: { mediaUrl: 'private-media', fileName: 'private-file' } },
];
const edges = [{ id: 'private-edge', source: nodes[0].id, target: nodes[1].id, sourceHandle: 'private', targetHandle: 'private' }];

function fixture(reply = '{"title":" Moon ","description":" Film "}', graph = nodes) {
  const bodies: string[] = [];
  const deps = {
    read: async (filter: { clerkUserId: string; _id: { toHexString(): string } }) =>
      filter.clerkUserId === 'owner' && filter._id.toHexString() === id ? { nodes: graph, edges } : null,
    model: () => canvasAgentModel({ apiKey: 'test', fetch: async (_, init) => {
      bodies.push(String(init?.body));
      if (reply === 'failure') return new Response('private provider error', { status: 503 });
      return Response.json({ id: 'resp_test', created_at: 1, model: 'gpt-6.3-astra', output: [{ id: 'msg_test', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: reply, annotations: [] }] }] });
    } }),
  };
  return { deps, bodies };
}

test('only the owner of a valid saved canvas can request a suggestion', async () => {
  const { deps, bodies } = fixture();
  await assert.rejects(suggestPlaza('editor', id, true, deps));
  await assert.rejects(suggestPlaza('owner', 'invalid', true, deps));
  await assert.rejects(suggestPlaza('owner', '0'.repeat(24), true, deps));
  assert.equal(bodies.length, 0);
});

test('sends localized instructions, cleaned text and numbered connections only', async () => {
  const { deps, bodies } = fixture();
  for (const isZh of [true, false]) {
    assert.deepEqual(await suggestPlaza('owner', id, isZh, deps), { title: 'Moon', description: 'Film' });
    const body = bodies.at(-1)!;
    assert.match(body, isZh ? /Traditional Chinese/ : /English/);
    assert.match(body, /Moon.*Movie.*Pan slowly.*\[0,1\]/);
    assert.doesNotMatch(body, /private|base64|https:|blob:|input_image/);
  }
});

test('bounds the graph and accepts exact output limits', async () => {
  const result = { title: 'a'.repeat(120), description: 'b'.repeat(2000) };
  const graph = Array.from({ length: 500 }, (_, i) => ({ ...nodes[0], id: String(i), data: { text: 'word '.repeat(1000) + 'private-tail' } }));
  const { deps, bodies } = fixture(JSON.stringify(result), graph);
  assert.deepEqual(await suggestPlaza('owner', id, false, deps), result);
  assert.ok(bodies[0].length < 30000);
  assert.doesNotMatch(bodies[0], /private-tail/);
});

test('rejects incomplete, excessive and failed results without leaking upstream errors or retrying', async () => {
  for (const reply of ['failure', 'invalid', '{}', ...['title', 'description'].flatMap(key => [' ', 'x'.repeat(key === 'title' ? 121 : 2001)].map(value => JSON.stringify({ title: 'Moon', description: 'Film', [key]: value })))]) {
    const { deps, bodies } = fixture(reply);
    await assert.rejects(suggestPlaza('owner', id, false, deps), /Suggestion unavailable/);
    assert.equal(bodies.length, 1);
  }
});
