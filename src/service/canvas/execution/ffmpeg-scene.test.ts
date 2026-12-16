import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { ffmpegProvider } from './providers/ffmpeg';
import type { CanvasDispatchContext } from './providers/types';
import { SCENE_MODEL } from '../catalog/ffmpeg-scene-model';
import { checkCanvasBudget } from './jobs/budget';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runFfmpeg } from '@/service/reel/concat';
import { canFeedChain, canJoinChain } from '../core/chain-fusion';
import { toolConstraintIssues } from '../core/tool-constraints';
import { createSceneSequence } from '../core/sequence/scene';
import { readSequence } from '../core/sequence/document';
import { detectSceneFile, sceneRanges } from './ffmpeg-scene';

const node = { id: 'detect', type: 'model', position: { x: 0, y: 0 }, data: { modelId: 'ffmpeg:scene-detect', status: 'completed', text: '0-1, 1-3' } } as const;
const edge = { id: 'video', source: 'src', sourceHandle: 'second', target: node.id, targetHandle: 'video' };
test('scene detection stays outside worker fusion and rejects invalid parameters', () => {
  assert.equal(canFeedChain(node), false);
  assert.equal(canJoinChain(node), false);
  assert.equal(toolConstraintIssues({ ...node, data: { ...node.data, toolParams: { ffmpegSceneThreshold: NaN, ffmpegSceneMinSec: -1 } } }, []).length, 2);
});
test('short first, internal and last shots merge without gaps', () => {
  assert.equal(sceneRanges([0.1, 1, 1.2, 2.8], 3, 0.5), '0-1, 1-3');
  assert.equal(sceneRanges([], 0.2, 0.5), '0-0.2');
});
test('one source wire backs multiple editable clips and the text node survives', () => {
  const src = { ...node, id: 'src', data: { modelId: 'ffmpeg:split' } };
  const next = createSceneSequence([src, node], [edge], node.id, 'seq', 'wire');
  if ('error' in next) assert.fail(next.error);
  assert.equal(next.nodes[1], node);
  assert.equal(next.edges[1]?.sourceHandle, 'second');
  const seq = readSequence(next.nodes[2]?.data.toolParams);
  assert.deepEqual(seq.tracks.video.map(c => [c.ref, c.inSec, c.outSec]), [['wire', 0, 1], ['wire', 1, 3]]);
});
test('a zero dollar budget permits a free scene report', async () => {
  const job = { modelId: SCENE_MODEL.id, outputKind: 'text', chargedUsd: 0 } as CanvasDispatchContext['initialJob'];
  await checkCanvasBudget({ nodeUsd: 0 }, job, {} as never, {} as never);
});
test('local FFmpeg render detects black to white and honors minimum duration', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'test-scenes-'));
  try {
    await runFfmpeg(dir, ['-f', 'lavfi', '-i', 'color=black:s=128x72:d=1:r=25', '-f', 'lavfi', '-i', 'color=white:s=128x72:d=2:r=25', '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0', '-c:v', 'libx264', 'input.mp4']);
    const video = await readFile(join(dir, 'input.mp4'));
    t.mock.method(globalThis, 'fetch', async () => new Response(video));
    const result = await ffmpegProvider.dispatch({
      initialJob: { _id: new ObjectId(), chargedUsd: 0 }, spec: SCENE_MODEL, node,
      inputs: { video: 'https://test.blob.vercel-storage.com/movie.mp4' },
      resolved: {
        now: () => new Date(), getUserCreditUsd: async () => 0,
        updateCanvasJob: async () => {}, updateCanvasNodeState: async () => {},
        persistText: async (text: string) => { assert.equal(text, '0-1, 1-3'); return 'mock.txt'; },
      },
    } as unknown as CanvasDispatchContext);
    assert.ok(result.ok);
    assert.equal(result.job.outputNodePatch?.text, '0-1, 1-3');
    assert.equal(result.job.outputKind, 'text');
    assert.equal(await detectSceneFile(dir, { ffmpegSceneMinSec: 1.5 }), '0-3');
    assert.equal(await detectSceneFile(dir, { ffmpegSceneThreshold: 1 }), '0-3');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
