import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { it } from 'node:test';
import type { CanvasNode } from '@/model/canvas';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { readSequence } from '@/service/canvas/core/sequence';
import { resolveFfmpegBinary } from '@/service/ffmpeg/video-encoder';
import { applyCanvasAgentOps } from './apply-ops';
import { BEAT_TOOL_HANDLERS, BEAT_TOOL_SCHEMAS } from './beat-sync-tools';
import { CANVAS_AGENT_TOOL_HANDLERS as H } from './tools';
import { createWorkingGraph } from './working-graph';

const input = { musicNodeId: 'music', videoNodeIds: ['second', 'first'], beatsPerClip: 2 };
function graph() {
  const nodes = ['first', 'second', 'music'].map((id): CanvasNode => {
    const music = id === 'music';
    const url = `https://x.public.blob.vercel-storage.com/${id}.${music ? 'wav' : 'mp4'}`;
    return { id, type: 'media', position: { x: 0, y: 0 }, data: {
      mediaKind: music ? 'audio' : 'video', mediaUrl: url, outputMeta: { url, durationSec: 8 },
    } };
  });
  return createWorkingGraph({ nodes, edges: [], assets: [], catalog: STATIC_CANVAS_MODELS });
}

// Real WAV clicks, deliberately offset from zero to catch hardcoded BPM-only cuts.
function wav(silent = false) {
  const samples = new Int16Array(8000 * 8);
  if (!silent) for (let i = 1600; i < samples.length; i += 4000) samples.fill(28000, i, i + 100);
  return execFileSync(resolveFfmpegBinary(), ['-v', 'error', '-f', 's16le', '-ar', '8000', '-ac', '1', '-i', 'pipe:0', '-f', 'wav', 'pipe:1'], { input: samples });
}

it('cuts on decoded clicks, wires music, and replays an editable sequence with beat markers', async t => {
  const g = graph();
  const initial = { nodes: [...g.nodes], edges: [] };
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array(wav())));
  const result = await BEAT_TOOL_HANDLERS.beat_sync(g, H, input);
  assert.equal(result.error, undefined);
  assert.equal(request.mock.callCount(), 1);
  assert.equal(request.mock.calls[0]!.arguments[0], g.nodes[2]!.data.mediaUrl);
  assert.equal(request.mock.calls[0]!.arguments[1]?.redirect, 'error');
  const replay = applyCanvasAgentOps(initial, g.ops).graph;
  const seq = readSequence(replay.nodes.find(n => n.id === result.nodeId)!.data.toolParams);
  const { video, audio } = seq.tracks;
  assert.deepEqual([...video, ...audio].map(item => replay.edges.find(e => e.id === item.ref)?.source), ['second', 'first', 'music']);
  assert.ok(Math.abs(audio[0]!.bpm! - 120) < 3);
  assert.ok(video.every(c => c.muted));
  const cut = video[0]!.outSec!;
  assert.ok(audio[0]!.beats!.includes(cut));
  assert.ok(Math.abs(cut - 0.7) < 0.08, String(cut));
  assert.ok(Math.abs(video[1]!.outSec! - 1) < 0.08);
});

it('rejects invalid IDs, untrusted media and duplicate clips before downloading', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected'); });
  const g = graph();
  assert.equal(BEAT_TOOL_SCHEMAS.beat_sync.safeParse({ ...input, url: 'https://example.org' }).success, false);
  for (const musicNodeId of ['first', 'missing', 'https://example.org']) {
    assert.ok((await BEAT_TOOL_HANDLERS.beat_sync(g, H, { ...input, musicNodeId })).error);
  }
  assert.ok((await BEAT_TOOL_HANDLERS.beat_sync(g, H, { ...input, videoNodeIds: ['first', 'first'] })).error);
  g.nodes[2]!.data.mediaUrl = 'https://example.org/audio.wav';
  assert.ok((await BEAT_TOOL_HANDLERS.beat_sync(g, H, input)).error);
  assert.equal(request.mock.callCount(), 0);
  assert.equal(g.ops.length, 0);
});

it('keeps all edits private on silence, oversized downloads or a late wiring failure', async t => {
  const g = graph();
  const before = JSON.stringify(g);
  const responses = [new Response(new Uint8Array(wav(true))), new Response('large', { headers: { 'content-length': '99999999' } }), new Response(new Uint8Array(wav()))];
  t.mock.method(globalThis, 'fetch', async () => responses.shift()!);
  assert.match(String((await BEAT_TOOL_HANDLERS.beat_sync(g, H, input)).error), /beat/i);
  assert.ok((await BEAT_TOOL_HANDLERS.beat_sync(g, H, input)).error);
  const handlers = { ...H, connect: (draft: typeof g, args: Parameters<typeof H.connect>[1]) =>
    args.sourceId === 'music' ? { error: 'wire failed' } : H.connect(draft, args) };
  assert.match(String((await BEAT_TOOL_HANDLERS.beat_sync(g, handlers, input)).error), /wire failed/);
  assert.equal(JSON.stringify(g), before);
});
