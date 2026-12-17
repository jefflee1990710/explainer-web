import assert from 'node:assert/strict';
import test from 'node:test';
import { canvasNodeSchema, type CanvasNode, type VideoPromptMode } from '@/model/canvas';
import { MAGI_2_CANVAS_MODEL_ID } from '../catalog/argolink-models';
import { decodeScdl, encodeScdl } from '../core/scdl/codec';
import { isGenerationInputPatch } from '../core/stale-outputs';
import { historySnapshot } from './diff';
import { generationIdentity } from './generation';
import { graphFromHistorySnapshot } from './reconstruct';

const video: CanvasNode = { id: 'v', type: 'model', position: { x: 0, y: 0 }, data: { modelId: MAGI_2_CANVAS_MODEL_ID, prompt: 'lake' } };
const modes: VideoPromptMode[] = ['raw', 'enhance', 'cinematic', 'director'];

test('saved nodes, SCDL and revision restoration preserve each video prompt mode', () => {
  for (const videoPromptMode of modes) {
    const node = { ...video, data: { ...video.data, videoPromptMode } };
    const graph = { nodes: [canvasNodeSchema.parse(node)], edges: [], groups: [] };
    assert.deepEqual(graph.nodes[0], node);
    assert.equal(decodeScdl(encodeScdl(graph)).nodes[0].data.videoPromptMode, videoPromptMode);
    assert.equal(graphFromHistorySnapshot(historySnapshot(graph), [])?.nodes[0].data.videoPromptMode, videoPromptMode);
  }
  assert.deepEqual(canvasNodeSchema.parse(video), video);
  assert.equal(canvasNodeSchema.safeParse({ ...video, data: { videoPromptMode: 'other' } }).success, false);
});

test('mode edits invalidate outputs and distinguish otherwise identical video runs', () => {
  const fingerprints = modes.map(videoPromptMode => {
    const node = { ...video, data: { ...video.data, videoPromptMode } };
    assert.equal(isGenerationInputPatch(video.data, { videoPromptMode }), true);
    assert.equal(isGenerationInputPatch(node.data, { videoPromptMode }), false);
    return generationIdentity(node, [node], [])?.fingerprint;
  });
  assert.equal(new Set(fingerprints).size, modes.length);
});
