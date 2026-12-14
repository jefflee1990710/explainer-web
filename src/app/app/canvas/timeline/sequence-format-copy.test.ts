import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { CanvasNode } from '@/model/canvas';
import { canvasSequenceSchema } from '@/model/canvas-sequence';
import { readSequence, syncSequenceWithEdges } from '@/service/canvas/core/sequence';
import { copySequenceFormat } from './sequence-format-copy';

it('copies only the chosen edit and rekeys original inputs, repeated instances and unused sources', () => {
  const sequence = canvasSequenceSchema.parse({ versions: [{ aspectRatio: '16:9', captionOverride: 'wide',
    sources: [{ ref: 'unused' }], excludedVideoRefs: ['unused'], tracks: {
      video: [{ id: 'a', ref: 'v', inSec: 2 }, { id: 'b', ref: 'v', inSec: 7 }],
      overlay: [{ id: 'logo', ref: 'i', kind: 'image' }], audio: [{ id: 'music', ref: 'a' }],
    } }] });
  const node: CanvasNode = { id: 'seq', type: 'model', position: { x: 0, y: 0 }, data: { modelId: 'ffmpeg:sequence', prompt: 'script', status: 'completed', outputUrl: 'old', toolParams: { sequence } } };
  const edges = Object.entries({ v: 'videos', unused: 'videos', a: 'audios', i: 'refImages', p: 'prompt', out: 'videos' }).map(([id, targetHandle]) => ({ id, source: id === 'out' ? 'seq' : id, sourceHandle: 'output', target: id === 'out' ? 'other' : 'seq', targetHandle }));
  const before = structuredClone({ node, edges });
  const copy = copySequenceFormat([node], edges, 'seq', '16:9', 'copy', id => `new-${id}`)!;
  assert.deepEqual(copy.edges, edges.slice(0, -1).map(e => ({ ...e, id: `new-${e.id}`, target: 'copy' })));
  assert.equal(copy.node.data.outputUrl, undefined);
  assert.equal(copy.node.data.status, 'idle');
  assert.equal(copy.node.data.prompt, 'script');
  const edit = readSequence(copy.node.data.toolParams);
  assert.equal(edit.versions, undefined);
  assert.equal(edit.captionOverride, 'wide');
  assert.deepEqual(edit.excludedVideoRefs, ['new-unused']);
  assert.deepEqual(edit.tracks.video.map(c => [c.ref, c.inSec]), [['new-v', 2], ['new-v', 7]]);
  assert.equal(edit.tracks.overlay[0]?.ref, 'new-i');
  assert.equal(edit.tracks.audio[0]?.ref, 'new-a');
  assert.deepEqual(syncSequenceWithEdges(edit, 'copy', copy.edges), edit);
  assert.deepEqual({ node, edges }, before);
  assert.equal(copySequenceFormat([node], edges, 'seq', '4:5', 'copy', id => id), null);
});
