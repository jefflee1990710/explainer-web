import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvasEdgeSchema, canvasNodeSchema } from '@/model/canvas';
import { canvasSequenceSchema } from '@/model/canvas-sequence';
import { findCanvasModel, STATIC_CANVAS_MODELS } from '../catalog/model-catalog';
import { parseSrt } from './captions';
import { buildExplainerGraph, explainerBeats, explainerStyles, explainerVideoSchema } from './explainer-video';
import { nodeRestrictionIssues } from './model-restrictions';
import { validateScdlGraph } from './scdl/validate';
import { syncSequenceWithEdges } from './sequence/document';

const base = explainerVideoSchema.parse({ topic: 'How clouds form', style: 'diagram', duration: 15, aspectRatio: '9:16', language: 'en', captions: 'clean' });
const origin = { x: 33, y: -42 };
const stage = { stage: 'One water droplet', background: '#fffffe', accent: '#ab3412' };

test('validates public presets and rejects arbitrary clones, speeds and fields', () => {
  assert.equal(base.voice, 'bella');
  assert.equal(base.speed, 1.2);
  for (const patch of [{ voice: 'private-clone' }, { speed: 2.1 }, { duration: 10 }, { topic: '  ' }, { html: '' }]) {
    assert.equal(explainerVideoSchema.safeParse({ ...base, ...patch }).success, false);
  }
});

test('six native directions produce valid idle graphs with synchronized editable tracks', () => {
  const directions = new Set<string>();
  for (const style of Object.keys(explainerStyles)) {
    for (const [i, duration] of [15, 30, 45, 60].entries()) {
      const settings = explainerVideoSchema.parse({ ...base, duration, style, language: ['en', 'zh-TW', 'zh-CN', 'en'][i],
        aspectRatio: ['9:16', '16:9', '1:1', '16:9'][i], captions: ['active-word', 'bold', 'clean', 'off'][i] });
      const scenes = explainerBeats(settings).map((_, j) => ({ narration: `Drop ${j}`, visual: 'Trace its path.' }));
      const graph = buildExplainerGraph(settings, { ...stage, scenes }, origin, 'sample');
      const { nodes, edges } = graph;
      validateScdlGraph({ nodes: nodes.map(n => canvasNodeSchema.parse(n)), edges: edges.map(e => canvasEdgeSchema.parse(e)) }, STATIC_CANVAS_MODELS);
      for (const node of nodes) {
        assert.equal(node.data.status, 'idle');
        assert.deepEqual(nodeRestrictionIssues(node, edges, findCanvasModel(node.data.modelId!)!, STATIC_CANVAS_MODELS), []);
      }
      assert.equal(nodes.length, 2 * scenes.length + 1);
      assert.equal(edges.length, 2 * scenes.length);
      assert.deepEqual(nodes[0].position, origin);
      directions.add(String(nodes[0].data.toolParams?.motionStyle));
      const timeline = nodes.at(-1)!;
      assert.equal(timeline.data.modelId, 'ffmpeg:sequence');
      const seq = canvasSequenceSchema.parse(timeline.data.toolParams?.sequence);
      assert.deepEqual(syncSequenceWithEdges(seq, timeline.id, edges), seq);
      assert.equal(seq.aspectRatio, settings.aspectRatio);
      assert.equal(seq.tracks.captions?.look, ['clean', 'bold', 'clean', undefined][i]);
      assert.equal(seq.tracks.captions?.mode, ['active-word', 'static', 'static', undefined][i]);
      const cues = parseSrt(seq.captionOverride!);
      if (settings.captions === 'off') assert.equal(seq.captionOverride, '');
      let elapsed = 0;
      scenes.forEach((scene, j) => {
        const audio = seq.tracks.audio[j], video = seq.tracks.video[j];
        assert.equal(audio.startSec, elapsed);
        assert.equal(audio.outSec, video.outSec);
        assert.equal(nodes[j * 2].data.durationSeconds, video.outSec);
        assert.equal(nodes[j * 2 + 1].data.prompt, scene.narration);
        if (settings.captions !== 'off') assert.deepEqual(cues[j], { start: elapsed, end: elapsed + video.outSec!, text: scene.narration });
        elapsed += video.outSec!;
      });
      assert.equal(elapsed, duration);
    }
  }
  assert.equal(directions.size, 6);
});
