import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import ffmpeg from 'ffmpeg-static';
import type { CanvasNode } from '@/model/canvas';
import { LAYOUT_MODEL } from '../catalog/ffmpeg-layout-model';
import { nodeRestrictionIssues } from '../core/model-restrictions';
import { buildLayoutArgs } from './ffmpeg-layout';
import { ffmpegProvider } from './providers/ffmpeg';

import { resolveNodeInputs } from '../core/graph/inputs';
import { expectedNodeMedia } from '../core/edit-media';

const spec = LAYOUT_MODEL;
test('layout resolves videos in wire order and estimates shortest playback', () => {
  const position = { x: 0, y: 0 };
  const nodes: CanvasNode[] = [
    { id: 'n', type: 'model', position, data: { modelId: spec.id, toolParams: { ffmpegLayoutAudio: 'mute' } } },
    ...['a', 'b'].map((id, i) => ({ id, type: 'model' as const, position, data: { modelId: 'video', outputUrl: `${id}.mp4`, durationSeconds: i + 5 } })),
  ];
  const edges = ['b', 'a'].map(source => ({ id: source, source, sourceHandle: 'output', target: 'n', targetHandle: 'videos' }));
  const resolved = resolveNodeInputs('n', nodes, edges, [spec]);
  assert.deepEqual(resolved.inputs.videos, ['b.mp4', 'a.mp4']);
  assert.deepEqual(expectedNodeMedia({ nodes, edges }, 'n'), { width: 1280, height: 720, estimated: true, durationSec: 5, hasAudio: false });
});
function issues(count: number, toolParams = {}, complete = true) {
  const node: CanvasNode = { id: 'n', type: 'model', position: { x: 0, y: 0 }, data: { modelId: spec.id, toolParams } };
  const edges = Array.from({ length: count }, (_, i) => ({ id: String(i), source: String(i), sourceHandle: 'output', target: 'n', targetHandle: 'videos' }));
  return nodeRestrictionIssues(node, edges, spec, [spec], complete);
}
const local = { videoFiles: ['red.mp4', 'blue.mp4'], durationsSec: [1, 0.5], hasAudioByVideo: [false, true] };
test('layout checks pending wires, resolved inputs and worker bounds', () => {
  assert.deepEqual(issues(1, {}, false), []);
  assert.match(issues(1).join(), /2/);
  assert.deepEqual(issues(4, { ffmpegLayout: 'grid' }), []);
  assert.ok(issues(5).length);
  assert.ok(issues(3, { ffmpegLayout: 'pip' }).length);
  const node: CanvasNode = { id: 'n', type: 'model', position: { x: 0, y: 0 }, data: { modelId: spec.id } };
  assert.equal(ffmpegProvider.validateInputs!(spec, node, { videos: ['a'], refImages: [] }).ok, false);
  for (const toolParams of [{ ffmpegPipScale: 0.7 }, { ffmpegPipScale: NaN }, { ffmpegLayout: 'unknown' }, { ffmpegLayoutAudio: 'all' }]) {
    assert.ok(issues(2, toolParams).length);
    assert.throws(() => buildLayoutArgs(spec.id, { toolParams }, local, 'out.mp4'));
  }
  assert.equal(buildLayoutArgs('ffmpeg:concat', {}, local, 'out.mp4'), null);
  assert.ok(buildLayoutArgs(spec.id, {}, local, 'out.mp4')!.includes('-an'));
});

test('real FFmpeg renders ordered splits, incomplete grid, PiP and optional sound', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'layout-'));
  const run = (...args: string[]) => execFileSync(ffmpeg!, ['-v', 'error', ...args], { cwd, timeout: 20000 });
  try {
    run('-f', 'lavfi', '-i', 'color=red:s=160x90:r=25:d=1', 'red.mp4');
    run('-f', 'lavfi', '-i', 'color=blue:s=90x160:r=30:d=0.5', '-f', 'lavfi', '-i', 'sine=d=0.3', 'blue.mp4');
    for (const ffmpegLayout of ['side-by-side', 'stacked', 'grid', 'pip']) {
      const grid = ffmpegLayout === 'grid';
      const inputs = grid ? { videoFiles: [...local.videoFiles, 'blue.mp4'], durationsSec: [1, 0.5, 0.5], hasAudioByVideo: [false, true, true] } : local;
      const toolParams = { ffmpegLayout, ffmpegLayoutAudio: ffmpegLayout === 'pip' ? 'mute' : 'mix' };
      run(...buildLayoutArgs(spec.id, { toolParams }, inputs, 'out.mp4')!);
      // Decode a small RGB frame so tests assert actual tile placement, not filter spelling.
      const rgb = run('-i', 'out.mp4', '-vf', 'scale=100:100', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-');
      const at = (x: number, y: number, channel: number) => rgb[(y * 100 + x) * 3 + channel]!;
      assert.ok(at(20, 20, 0) > 180, ffmpegLayout);
      assert.ok(at(grid ? 75 : 80, grid ? 25 : 80, 2) > 180, ffmpegLayout);
      if (grid) assert.ok(at(25, 75, 2) > 180 && at(75, 75, 2) < 10);
      if (ffmpegLayout === 'side-by-side') assert.ok(at(75, 20, 2) > 180);
      if (ffmpegLayout === 'stacked') assert.ok(at(75, 20, 0) > 180);
      const samples = run('-i', 'out.mp4', '-map', '0:v', '-map', '0:a?', '-vf', 'scale=2:2', '-f', 'framemd5', '-').toString();
      assert.equal(samples.includes('audio'), ffmpegLayout !== 'pip');
      assert.ok(Math.abs((samples.match(/^0,/gm)?.length ?? 0) - 15) <= 1);
    }
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});
