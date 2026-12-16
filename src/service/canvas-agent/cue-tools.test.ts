import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { CanvasNode } from '@/model/canvas';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { readSequence } from '@/service/canvas/core/sequence';
import { applyCanvasAgentOps } from './apply-ops';
import { CUE_TOOL_HANDLERS as cues, CUE_TOOL_SCHEMAS } from './cue-tools';
import { CANVAS_AGENT_TOOL_HANDLERS as h } from './tools';
import { createWorkingGraph } from './working-graph';

function fixture() {
  const nodes = (['video', 'image', 'audio', 'video'] as const).map((mediaKind, i): CanvasNode => {
    const url = `https://example.com/${i}`;
    return { id: `n${i}`, type: 'media', position: { x: 0, y: 0 }, data: {
      mediaKind, mediaUrl: url, outputMeta: { url, durationSec: 8, width: 1920, height: 1080 },
    } };
  });
  return { nodes, g: createWorkingGraph({ nodes, edges: [], catalog: STATIC_CANVAS_MODELS, assets: [] }) };
}

const time = { startSec: 1, endSec: 3 };
it('appends full-frame B-roll and timed audio, preserving edits and reusing a wire on replay', () => {
  const { g, nodes } = fixture();
  const result = cues.smart_broll(g, h, { nodeId: 'n0', cues: [
    { ...time, sourceId: 'n1' }, { startSec: 4, endSec: 6, sourceId: 'n3' },
  ] });
  assert.equal(result.error, undefined);
  const nodeId = result.nodeId as string;
  const node = g.nodes.find(n => n.id === nodeId)!;
  const seq = readSequence(node.data.toolParams);
  assert.equal(seq.aspectRatio, '16:9');
  assert.equal(seq.tracks.video.length, 1);
  assert.deepEqual(seq.tracks.overlay.map(l => [l.kind, l.cover, l.scalePct]), [['image', true, 100], ['video', true, 100]]);
  seq.tracks.overlay[0]!.keyframes = [{ sec: 1, x: -5, y: 0, scalePct: 110, opacity: 1 }];
  seq.captionOverride = 'Keep this';
  node.data.toolParams = { sequence: seq };
  const sound = cues.sound_design(g, h, { nodeId, cues: [
    { ...time, sourceId: 'n2', gainDb: -9 }, { startSec: 5, endSec: 6, sourceId: 'n2' },
  ] });
  assert.equal(sound.error, undefined);
  const replay = applyCanvasAgentOps({ nodes, edges: [] }, g.ops).graph;
  const after = readSequence(replay.nodes.find(n => n.id === nodeId)!.data.toolParams);
  assert.deepEqual(after.tracks.overlay, seq.tracks.overlay);
  assert.equal(after.captionOverride, seq.captionOverride);
  assert.equal(after.tracks.audio[0]!.ref, after.tracks.audio[1]!.ref);
  assert.notEqual(after.tracks.audio[0]!.id, after.tracks.audio[1]!.id);
  assert.deepEqual(after.tracks.audio.map(a => [a.startSec, a.outSec]), [[1, 2], [5, 1]]);
  assert.equal(after.tracks.audio[0]!.gainDb, -9);
});

it('creates only idle prompt models and preserves audio when adding a visual', () => {
  const { g } = fixture();
  const sound = cues.sound_design(g, h, { nodeId: 'n0', cues: [{ ...time, prompt: 'Door creak' }] });
  assert.equal(sound.error, undefined);
  const nodeId = sound.nodeId as string;
  const image = cues.smart_broll(g, h, { nodeId, cues: [{ ...time, prompt: 'Oak door' }] });
  assert.equal(image.error, undefined);
  assert.deepEqual(g.nodes.filter(n => n.data.prompt).map(n => [n.data.modelId, n.data.status]), [
    ['argolink:seed-audio-1.0', 'idle'], ['openrouter:bytedance-seed/seedream-5-5', 'idle'],
  ]);
  assert.equal(readSequence(g.nodes.find(n => n.id === nodeId)!.data.toolParams).tracks.audio.length, 1);
  assert.equal(g.executionRequest, undefined);
});

it('rejects invalid ranges, ambiguous prompts, empty batches and excessive counts', () => {
  for (const batch of [[], [{ ...time }], [{ ...time, prompt: ' ' }], [{ ...time, prompt: 'x', sourceId: 'n2' }],
    [{ ...time, endSec: 1, sourceId: 'n2' }], Array(9).fill({ ...time, sourceId: 'n2' })]) {
    assert.equal(CUE_TOOL_SCHEMAS.sound_design.safeParse({ nodeId: 'n0', cues: batch }).success, false);
  }
});

it('checks remaining track capacity and the final Seed Audio prompt length atomically', () => {
  const { g } = fixture();
  const first = cues.sound_design(g, h, { nodeId: 'n0', cues: [{ ...time, sourceId: 'n2' }] });
  const nodeId = first.nodeId as string;
  const before = structuredClone([g.nodes, g.edges, g.ops, g.addedNodes]);
  for (const batch of [Array(8).fill({ ...time, sourceId: 'n2' }), [{ ...time, prompt: 'x'.repeat(3000) }]]) {
    assert.ok(cues.sound_design(g, h, { nodeId, cues: batch }).error);
    assert.deepEqual([g.nodes, g.edges, g.ops, g.addedNodes], before);
  }
});

it('rolls back the entire batch including sequence creation, wires and pending models', () => {
  for (const invalid of [{ ...time, sourceId: 'n2' }, { ...time, sourceId: 'missing' }, { ...time, sourceId: 'n1', endSec: 9 }]) {
    const { g } = fixture();
    const before = structuredClone([g.nodes, g.edges, g.ops, g.addedNodes]);
    const res = cues.smart_broll(g, h, { nodeId: 'n0', cues: [{ ...time, prompt: 'Door' }, invalid] });
    assert.ok(res.error);
    assert.deepEqual([g.nodes, g.edges, g.ops, g.addedNodes], before);
  }
});
