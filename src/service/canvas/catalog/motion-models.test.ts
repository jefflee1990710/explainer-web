import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasEdge, CanvasNode } from '@/model/canvas';
import { validateEdgeConnection } from '../core/graph/ports';
import { modelRestrictions, nodeRestrictionIssues } from '../core/model-restrictions';
import { findCanvasModel } from './model-catalog';
import { estimateCanvasModelCostUsd } from './pricing';

const stills = ['svg-image', 'svg-refine'];
const videos = ['hyperframes', 'svg-animation', 'kinetic-text', 'animated-chart', 'ui-animation'];
const spec = (slug: string) => {
  const model = findCanvasModel(`scro:${slug}`);
  assert.ok(model, slug);
  return model;
};
const node = (slug: string, data: CanvasNode['data'] = {}): CanvasNode => ({
  id: 'n', type: 'model', position: { x: 0, y: 0 }, data: { modelId: slug, ...data },
});
const wires = (...handles: string[]): CanvasEdge[] => handles.map((targetHandle, i) => ({
  id: String(i), source: `s${i}`, target: 'n', sourceHandle: 'output', targetHandle,
}));

test('motion ports work for inline and wired prompts, pending references and kinetic audio', () => {
  for (const slug of [...stills, ...videos]) {
    const model = spec(slug);
    assert.equal(findCanvasModel(slug), model);
    assert.equal(model.output.type, stills.includes(slug) ? 'image' : 'video');
    assert.deepEqual(model.presets, ['16:9', '9:16', '1:1', '4:5', '4:3', '3:4']);
    assert.equal(modelRestrictions(model).defaultResolution, stills.includes(slug) ? '2k' : '720p');
    const required = ['ui-animation', 'svg-refine'].includes(slug);
    const n = node(slug);
    assert.deepEqual(nodeRestrictionIssues(n, [], model, undefined, false), []);
    assert.match(nodeRestrictionIssues(n, [], model).join(' '), /prompt/);
    assert.equal(nodeRestrictionIssues(n, wires('prompt'), model).length, required ? 1 : 0);
    assert.deepEqual(nodeRestrictionIssues(node(slug, { prompt: 'Title' }), wires('refImages'), model), []);
    assert.deepEqual(nodeRestrictionIssues(n, wires('prompt', 'refImages', 'refImages'), model), []);
    assert.match(nodeRestrictionIssues(n, wires('prompt', 'refImages', 'refImages', 'refImages'), model).join(' '), /at most 2/);
    const source = { ...node('scro:tts'), id: 'audio' };
    const audio = { source: source.id, target: n.id, targetHandle: 'refAudio' };
    assert.equal(validateEdgeConnection([source, n], [], audio).valid, slug === 'kinetic-text');
    assert.equal(nodeRestrictionIssues(n, wires('prompt', 'refImages', 'refAudio'), model).length, slug === 'kinetic-text' ? 0 : 1);
  }
});

test('motion preflight rejects invalid settings even for saved aliases and partial drafts', () => {
  const issues = (toolParams: Record<string, unknown>) => nodeRestrictionIssues(node('svg-animation', { toolParams }), [], spec('svg-animation'), undefined, false);
  assert.deepEqual(issues({ motionFps: 60, motionBackground: '#abc123', motionScene: {}, motionLocal: false, motionLoop: true, motionColors: '#fff' }), []);
  for (const motionBackground of ['transparent', '#fff', '#0000', '#aabbccdd']) assert.deepEqual(issues({ motionBackground }), []);
  assert.ok(issues({ motionScene: { width: 8000 } }).length);
  assert.ok(issues({ durationPreset: '60s' }).length);
  for (const params of [{ motionFps: 25 }, { motionFps: '30' }, { motionBackground: 'red' }, { motionLoop: 1 }, { motionLocal: 'true' }, { motionScene: [] }, { motionScene: null }, { motionStyle: 3 }, { motionColors: [] }, { motionFont: false }, { motionData: {} }, { motionEdit: [] }]) assert.ok(issues(params).length);
  for (const slug of ['svg-image', 'svg-animation']) {
    for (const data of [{ durationSeconds: 1.5 }, { durationSeconds: 31 }, { resolution: '480p' }, { aspectRatio: '21:9' }] as const) {
      assert.ok(nodeRestrictionIssues(node(slug, data), wires('prompt'), spec(slug)).length);
    }
  }
  assert.ok(nodeRestrictionIssues(node('svg-image', { durationSeconds: 5 }), wires('prompt'), spec('svg-image')).length);
});

test('motion prices cover Astra and rendering without markup or token overrides', () => {
  for (const slug of [...stills, ...videos]) {
    const model = spec(slug);
    const still = stills.includes(slug);
    const price = (resolution?: string, durationSeconds?: number) => estimateCanvasModelCostUsd(model, { resolution, durationSeconds, inputTokens: 0, outputTokens: 0, markup: 0 });
    assert.equal(price(), model.basePriceUsd);
    assert.equal(price(), still ? 0.2123 : 0.2231);
    assert.throws(() => price('480p'));
    if (still) assert.deepEqual(['1k', '2k', '4k'].map(r => price(r)), [0.2069, 0.2123, 0.2339]);
    else {
      assert.deepEqual(['720p', '1080p', '4k'].map(r => price(r, 5)), [0.2231, 0.2411, 0.3491]);
      assert.equal(price('4k', 30), 1.0691);
      for (const seconds of [0, 1.1, 31, NaN]) assert.throws(() => price('720p', seconds));
    }
  }
});
