import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasEdge, CanvasNode } from '@/model/canvas';
import { resolveNodeInputs, validateEdgeConnection } from '@/service/canvas/core/graph';
import { suggestInputConnections } from './missing-input-connections';

const position = { x: 0, y: 0 };
const target: CanvasNode = { id: 't', type: 'model', position, data: { modelId: 'openrouter:bytedance-seed/seedream-5-5' } };
const prompt: CanvasNode = { id: 'p', type: 'prompt', position, data: { text: 'Draw a bird' } };
const image: CanvasNode = { id: 'i', type: 'media', position, data: { mediaKind: 'image', mediaUrl: 'https://example.org/bird.png' } };
const nodes = [target, prompt, image];
const wire = (source: string, targetHandle: string): CanvasEdge => ({ id: targetHandle, source, sourceHandle: 'output', target: 't', targetHandle });

test('disconnected Seedream gets a prompt and optional reference once, with stable unique IDs', () => {
  const suggestions = suggestInputConnections(nodes, [], 't');
  assert.deepEqual(suggestions.map(e => [e.source, e.targetHandle]), [['p', 'prompt'], ['i', 'refImages']]);
  assert.deepEqual(suggestInputConnections(nodes, [], 't'), suggestions);
  assert.equal(new Set(suggestions.map(e => e.id)).size, 2);
  for (const edge of suggestions) assert.ok(validateEdgeConnection(nodes, [], edge).valid);
  const { inputs } = resolveNodeInputs('t', nodes, suggestions);
  assert.equal(inputs.prompt, prompt.data.text);
  assert.deepEqual(inputs.refImages, [image.data.mediaUrl]);
  assert.deepEqual(suggestInputConnections(nodes, suggestions, 't'), []);
  const existing = [{ ...wire('p', 'prompt'), id: suggestions[1].id }];
  assert.notEqual(suggestInputConnections(nodes, existing, 't')[0].id, existing[0].id);
});

test('ambiguous sources are skipped independently, not chosen by order', () => {
  assert.deepEqual(suggestInputConnections([...nodes, { ...prompt, id: 'q' }], [], 't').map(e => e.source), ['i']);
  assert.deepEqual(suggestInputConnections([...nodes, { ...image, id: 'j' }], [], 't').map(e => e.source), ['p']);
});

test('never supersedes inline or edited prompts, pending wires, or populated multi-inputs', () => {
  for (const data of [{ prompt: 'Inline' }, { toolParams: { promptEdited: true } }]) {
    const edited = { ...target, data: { ...target.data, ...data } };
    assert.deepEqual(suggestInputConnections([edited, prompt, image], [wire('other', 'refImages')], 't'), []);
  }
  assert.deepEqual(suggestInputConnections(nodes, [wire('other', 'prompt'), wire('other2', 'refImages')], 't'), []);
});

test('ignores blank prompts, absent URLs, unsettled uploads, other media and generated outputs', () => {
  const invalid: CanvasNode[] = [target, { ...prompt, data: { text: ' ' } }, { ...image, data: { mediaKind: 'image' } },
    { ...image, id: 'video', data: { ...image.data, mediaKind: 'video' } },
    { ...image, id: 'busy', data: { ...image.data, mediaUpload: { phase: 'uploading' } } },
    { ...target, id: 'output', data: { ...target.data, outputUrl: image.data.mediaUrl } }];
  assert.deepEqual(suggestInputConnections(invalid, [], 't'), []);
  assert.deepEqual(suggestInputConnections(nodes, [], 'p'), []);
  assert.deepEqual(suggestInputConnections(nodes, [], 'unknown'), []);
});

test('only counts compatible sources and never closes a cycle', () => {
  const back = { ...wire('t', 'image'), target: 'i' };
  assert.deepEqual(suggestInputConnections([target, image], [back], 't'), []);
  assert.deepEqual(suggestInputConnections([target, image, { ...image, id: 'j' }], [back], 't').map(e => e.source), ['j']);
});

test('supports a required original image but never guesses a depth map or video frame role', () => {
  const model = (modelId: string): CanvasNode => ({ ...target, data: { modelId } });
  assert.deepEqual(suggestInputConnections([model('scro:depth-estimation'), image], [], 't').map(e => e.targetHandle), ['originalImage']);
  assert.deepEqual(suggestInputConnections([model('scro:depth-reframe'), image], [], 't'), []);
  const video = model('openrouter:bytedance/seedance-2.5');
  assert.deepEqual(suggestInputConnections([video, image], [], 't'), []);
  assert.deepEqual(suggestInputConnections([video, image], [wire('frame', 'startImage')], 't'), []);
});
