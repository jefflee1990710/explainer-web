import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import type { CanvasNode, CanvasEdge, CanvasJob } from '@/model/canvas';
import { generationIdentity, restoreGenerationNodes } from './generation';
import { MAGI_2_CANVAS_MODEL_ID } from '@/service/canvas/catalog/argolink-models';

test('video duration is significant and equivalent duplicate nodes match', () => {
  const video = { ...target, data: { modelId: MAGI_2_CANVAS_MODEL_ID, prompt: 'lake', durationSeconds: 5 } };
  const copy = { ...video, id: 'copy' };
  const identity = generationIdentity(video, [video], []);
  assert.equal(identity?.kind, 'video');
  assert.deepEqual(identity, generationIdentity(copy, [copy], []));
  copy.data = { ...copy.data, durationSeconds: 10 };
  assert.notDeepEqual(identity, generationIdentity(copy, [copy], []));
});

const position = { x: 0, y: 0 };
const target: CanvasNode = { id: 't', type: 'model', position, data: { modelId: 'google:gemini-nano-banana-2.1', prompt: 'lake', seed: 0, toolParams: { a: 1, b: 2 } } };
const sources: CanvasNode[] = ['a', 'b'].map(id => ({ id, position, type: 'model', data: { modelId: target.data.modelId, outputKind: 'image', outputUrl: `https://example.com/${id}` } }));
const edges: CanvasEdge[] = sources.map(({ id }) => ({ id, source: id, target: 't', sourceHandle: 'image', targetHandle: 'refImages' }));
const nodes = [target, ...sources];
const key = generationIdentity(target, nodes, edges);

test('ordered wires, upstream URLs and parameters affect identity, presentation and previous results do not', () => {
  assert.ok(key);
  const change = (data: CanvasNode['data']) => {
    const node = { ...target, data: { ...target.data, ...data } };
    return generationIdentity(node, [node, ...sources], edges);
  };
  assert.deepEqual(change({ label: 'copy', outputUrl: 'old', toolParams: { b: 2, a: 1 } }), key);
  for (const data of [{ seed: 1 }, { prompt: 'sea' }, { negativePrompt: 'sand' }, { toolParams: { a: 2 } }, { modelId: 'unavailable' }]) assert.notDeepEqual(change(data), key);
  assert.notDeepEqual(generationIdentity(target, nodes, [...edges].reverse()), key);
  assert.notDeepEqual(generationIdentity(target, [target, sources[0], { ...sources[1], data: { ...sources[1].data, outputUrl: 'new' } }], edges), key);
});

test('only matching completed jobs from the same canvas restore, marking downstream previews stale', () => {
  assert.ok(key);
  const canvasId = new ObjectId();
  const job: CanvasJob = {
    _id: new ObjectId(), canvasId, nodeId: 'other', status: 'completed', modelId: key.modelId,
    clerkUserId: 'editor', provider: 'google', providerModelId: 'gemini-nano-banana-2.1',
    chargedUsd: 0.05, createdAt: new Date(), updatedAt: new Date(),
    inputSnapshot: { generationFingerprint: key.fingerprint }, outputKind: 'image', outputUrl: 'https://example.com/result',
  };
  const downstream = { ...sources[0], id: 'down' };
  const graph = { _id: canvasId, nodes: [...nodes, downstream], edges: [...edges, { ...edges[0], source: 't', target: 'down', id: 'down' }] };
  for (const patch of [{ canvasId: new ObjectId() }, { status: 'running' as const }, { inputSnapshot: {} }, { outputKind: 'video' as const }, { outputUrl: '' }]) {
    assert.equal(restoreGenerationNodes(graph, 't', { ...job, ...patch }), null);
  }
  const busy = { ...target, data: { ...target.data, status: 'running' as const } };
  assert.equal(restoreGenerationNodes({ ...graph, nodes: [busy, ...sources] }, 't', job), null);
  const flowRunId = 'parallel-12345678-1234-4123-8123-123456789abc';
  const parallelFlowRuns = { [flowRunId]: { flowRunId, status: 'running' as const, currentWave: 1, totalWaves: 1,
    waveIndex: 0, waves: [['t']], activeWaveJobIds: [], failedNodeIds: [], startedAt: new Date(), updatedAt: new Date() } };
  assert.equal(restoreGenerationNodes({ ...graph, parallelFlowRuns }, 't', job), null);
  const restored = restoreGenerationNodes(graph, 't', job);
  assert.equal(restored?.[0].data.outputUrl, job.outputUrl);
  assert.equal(restored?.[3].data.staleOutputUrl, downstream.data.outputUrl);
  assert.equal(target.data.outputUrl, undefined);
});
