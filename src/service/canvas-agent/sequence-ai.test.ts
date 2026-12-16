import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasNode } from '@/model/canvas';
import { canvasSequenceSchema } from '@/model/canvas-sequence';
import { canvasAgentModel } from './model';
import { createSequencePlanner } from './sequence-ai';

function fixture() {
  const position = { x: 0, y: 0 };
  const nodes: CanvasNode[] = [
    { id: 'seq', type: 'model', position, data: { modelId: 'ffmpeg:sequence' } },
    ...(['video', 'audio', 'image'] as const).map(mediaKind => ({ id: mediaKind, type: 'media' as const, position,
      data: { mediaKind, mediaUrl: `https://unit.blob.vercel-storage.com/${mediaKind}` } })),
  ];
  const edges = ['videos', 'audios', 'refImages'].map((targetHandle, i) => ({ id: `e${i}`, source: nodes[i+1]!.id,
    sourceHandle: 'output', target: 'seq', targetHandle }));
  const input = { canvasId: 'canvas', nodeId: 'seq', auto: true, instruction: '', startSec: 2, endSec: 6,
    seq: canvasSequenceSchema.parse({ tracks: { video: [{ id: 'a', ref: 'e0', inSec: 3, outSec: 19, speed: 2 }],
      audio: [{ id: 'b', ref: 'e1', startSec: 2, inSec: 1 }] },
      captionOverride: '1\n00:00:00,000 --> 00:00:01,000\nexcluded\n\n2\n00:00:03,000 --> 00:00:04,000\nselected' }) };
  const calls = { intervals: [] as unknown[], samples: 0, beats: 0, bodies: [] as string[], now: 0, fail: false, reply: JSON.stringify({ summary: 'Zoom', effects: [{ kind: 'motion', startSec: 3, endSec: 4 }] }) };
  const plan = createSequencePlanner({
    read: async user => user === 'outsider' ? null : { nodes, edges, resourceGrants: [] },
    now: () => calls.now,
    sample: async media => {
      calls.samples++;
      calls.intervals.push(media.interval);
      if (calls.fail) throw Error('private');
      return [{ jpeg: Buffer.from('pixels'), seconds: 11 }];
    },
    beats: async () => { calls.beats++; return { bpm: 60, beats: [2, 3, 4] }; },
    model: () => canvasAgentModel({ apiKey: 'test', fetch: async (_, init) => {
      calls.bodies.push(String(init?.body));
      return Response.json({ id: 'resp_test', created_at: 1, model: 'gpt-6.3-astra', output: [{ id: 'msg_test', type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: calls.reply, annotations: [] }] }] });
    } }),
  });
  return { input, nodes, plan, calls };
}

test('checks membership, grants, active wires and range before analysis', async () => {
  const { plan, input, nodes, calls } = fixture();
  assert.ok('error' in await plan('outsider', input));
  for (const patch of [{ endSec: 9 }, { startSec: 6 }, { nodeId: 'audio' }, { auto: false }]) {
    assert.ok('error' in await plan('owner', { ...input, ...patch }));
  }
  nodes[1]!.data.mediaKind = 'audio';
  assert.ok('error' in await plan('owner', input));
  nodes[1]!.data.mediaKind = 'video';
  nodes[1]!.data.characterId = 'private';
  assert.ok('error' in await plan('owner', input));
  delete nodes[1]!.data.characterId;
  input.seq.tracks.video[0]!.ref = 'e1';
  assert.ok('error' in await plan('owner', input));
  assert.equal(calls.samples + calls.beats + calls.bodies.length, 0);
});

test('maps trim, speed and music onto absolute timeline; caches only analysis within scope', async () => {
  const { plan, input, calls, nodes } = fixture();
  const copy = structuredClone(input);
  assert.deepEqual(await plan('u', input), { plan: JSON.parse(calls.reply) });
  assert.deepEqual(input, copy);
  assert.deepEqual(calls.intervals, [{ startSec: 7, endSec: 15 }]);
  const body = calls.bodies[0]!;
  assert.match(body, /selected/);
  assert.match(body, /timeline 4s/);
  assert.match(body, /cGl4ZWxz/);
  assert.doesNotMatch(body, /excluded|vercel-storage/);
  await plan('u', input);
  assert.deepEqual([calls.samples, calls.beats, calls.bodies.length], [1, 1, 2]);
  await plan('v', input);
  await plan('v', { ...input, canvasId: 'other' });
  nodes[1]!.data.lastJobId = 'new';
  await plan('v', input);
  calls.now += 600_000;
  await plan('v', input);
  assert.deepEqual([calls.samples, calls.beats], [5, 4]);
});

test('Auto accepts only real timeline beats or highlights and never combines the two', async () => {
  const { plan, input, calls } = fixture();
  input.startSec = 0;
  input.endSec = 8;
  const first = input.seq.tracks.video[0]!;
  first.outSec = 11;
  input.seq.tracks.video.push({ ...first, id: 'second', inSec: 11, outSec: 19 });
  const highlights = [{ title: 'Hook', startSec: 1, endSec: 6 }];
  for (const patch of [{ highlights }, { beatCuts: [3] }]) {
    calls.reply = JSON.stringify({ summary: 'Cut', ...patch });
    assert.deepEqual(await plan('u', input), { plan: JSON.parse(calls.reply) });
  }
  for (const patch of [{ highlights, beatCuts: [3] }, { beatCuts: [2] }]) {
    calls.reply = JSON.stringify({ summary: 'Cut', ...patch });
    assert.ok('error' in await plan('u', input));
  }
});

test('rejects invented edits and forbidden cut modes; retries failed sampling without leaking errors', async () => {
  const { plan, input, calls } = fixture();
  calls.fail = true;
  const cue = { startSec: 3, endSec: 4 };
  for (const patch of [{ beatCuts: [3, 4] }, { highlights: [{ ...cue, title: 'test' }] },
    { broll: [{ ...cue, ref: 'e1' }] }, { sounds: [{ ...cue, ref: 'foreign' }] },
    { effects: [{ ...cue, kind: 'motion', endSec: 7 }] }]) {
    calls.reply = JSON.stringify({ summary: 'Edit', ...patch });
    assert.ok('error' in await plan('u', { ...input, auto: false, instruction: 'zoom' }));
  }
  calls.reply = JSON.stringify({ summary: 'Edit', beatCuts: [3.2, 4] });
  assert.ok('error' in await plan('u', input));
  calls.fail = false;
  calls.reply = JSON.stringify({ summary: 'Edit', broll: [{ ...cue, ref: 'e2' }], sounds: [{ ...cue, ref: 'e1' }] });
  assert.ok('plan' in await plan('u', input));
  assert.equal(calls.samples, 7);
  assert.doesNotMatch(calls.bodies.join(''), /private/);
});
