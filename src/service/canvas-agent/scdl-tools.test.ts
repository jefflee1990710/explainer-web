import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorkingGraph } from './working-graph';
import { scdlTools } from './scdl-tools';
import { affectedModelNodes } from './affected-nodes';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';

function setup() {
  const g = createWorkingGraph({ catalog: STATIC_CANVAS_MODELS, assets: [], edges: [], nodes: [
    { id: 'a', type: 'prompt', position: { x: 0, y: 0 }, data: { text: 'Keep' } },
    { id: 'b', type: 'model', position: { x: 10, y: 0 }, data: { modelId: 'ffmpeg:concat', label: 'Old', outputUrl: 'https://example.org/video', lastJobId: 'j' } },
  ] });
  const tools = scdlTools(g);
  async function call(name: keyof typeof tools, input: unknown) {
    const execute = tools[name].execute as unknown as (input: unknown) => Promise<Record<string, unknown>>;
    return execute(input);
  }
  return { g, call };
}
const edits = ['a', 'b'].map(nodeId => ({ nodeId, fieldsXml: `<field name="label"><string>${nodeId} &amp; scene</string></field>` }));

test('SCDL batch rename preserves completed outputs and skips workflow repair', async () => {
  const { g, call } = setup();
  const { revision, xml } = await call('read_scdl', {});
  assert.doesNotMatch(String(xml), /lastJobId|outputUrl/);
  const before = structuredClone(g.nodes);
  const { draftId } = await call('edit_scdl', { revision, edits });
  assert.ok(draftId);
  assert.equal((await call('validate_scdl', { draftId })).ok, true);
  assert.deepEqual(g.nodes, before);
  assert.equal((await call('apply_scdl', { draftId })).ok, true);
  assert.deepEqual(g.nodes, before.map(n => ({ ...n, data: { ...n.data, label: `${n.id} & scene` } })));
  assert.deepEqual(g.ops.map(o => o.kind), ['update_node', 'update_node']);
  assert.deepEqual(affectedModelNodes(g), []);
});

test('SCDL text edits invalidate generated previews and drafts cannot be applied twice', async () => {
  const { g, call } = setup();
  const model = STATIC_CANVAS_MODELS.find(m => m.category === 'text');
  assert.ok(model);
  g.nodes[1].data = { modelId: model.id, outputUrl: 'https://example.org/text' };
  const { revision } = await call('read_scdl', { nodeIds: ['b'] });
  const { draftId } = await call('edit_scdl', { revision, edits: [
    { nodeId: 'b', fieldsXml: '<field name="prompt"><string>New text</string></field>' },
  ] });
  assert.deepEqual((await call('validate_scdl', { draftId })).generationInputsChanged, ['b']);
  assert.equal((await call('apply_scdl', { draftId })).ok, true);
  assert.equal(g.nodes[1].data.prompt, 'New text');
  assert.equal(g.nodes[1].data.staleOutputUrl, 'https://example.org/text');
  assert.ok((await call('apply_scdl', { draftId })).error);
});

test('SCDL rejects protected fields, malformed batches and stale drafts atomically', async () => {
  const { g, call } = setup();
  const { revision } = await call('read_scdl', {});
  for (const fieldsXml of ['<bad>', '<field name="outputUrl"><string>x</string></field>', '<field name="modelId"><string>other</string></field>']) {
    assert.ok((await call('edit_scdl', { revision, edits: [edits[0], { nodeId: 'b', fieldsXml }] })).error);
  }
  const { draftId } = await call('edit_scdl', { revision, edits });
  g.nodes[0].data.text = 'Concurrent change';
  assert.ok((await call('apply_scdl', { draftId })).error);
  assert.equal(g.nodes[0].data.label, undefined);
  assert.deepEqual(g.ops, []);
});
