import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
// @ts-expect-error jsdom is a transitive dependency without declarations.
import { JSDOM } from 'jsdom';
import { CanvasRunPreview } from '../canvas-run-preview';
import type { CanvasNode } from '@/model/canvas';
import type { CanvasModelSpec } from '@/model/canvas-model';
import { appendVariationGraph, stageVideoVariations, variationScopeMatches } from './video-variations';
import { runPreview } from './run-preview';

const spec: CanvasModelSpec = {
  id: 'video', name: 'Video', category: 'video', provider: 'openrouter', providerModelId: 'meta/muse-video-2',
  inputs: [], presets: [], defaultPresetId: '', basePriceUsd: 0.72, supportsDuration: true, defaultDurationSeconds: 5,
  output: { id: 'output', type: 'video', label: 'Video', labels: { en: 'Video', 'zh-Hant': '影片' } },
};
const source: CanvasNode = { id: 'original', type: 'model', position: { x: 10, y: 40 }, data: {
  modelId: spec.id, seed: 123, prompt: 'ocean', durationSeconds: 5, status: 'completed', outputUrl: 'old',
  lastJobId: 'paid', lastCostUsd: 1, outputKind: 'video', staleOutputUrl: 'old', toolParams: { audio: true },
} };
const inputs = ['b', 'a'].map(id => ({id, source: id, sourceHandle: 'output', target: source.id, targetHandle: 'refImages'}));
const edges = [...inputs, { ...inputs[0], id: 'downstream', source: source.id, target: 'edit' }];

test('staging leaves the source intact, preserves input order and quotes only independent copies', () => {
  const original = structuredClone([source, edges]);
  for (const count of [2, 3, 4]) {
    const batch = stageVideoVariations([source], edges, [spec], source.id, count)!;
    const ids = batch.nodes.map(n => n.id);
    assert.equal(new Set(ids).size, count);
    assert.equal(new Set(batch.edges.map(e => e.id)).size, count * inputs.length);
    assert.equal(new Set(batch.nodes.map(n => n.position.x)).size, count);
    for (const node of batch.nodes) {
      assert.deepEqual(batch.edges.filter(e => e.target === node.id).map(e => e.source), ['b', 'a']);
      assert.deepEqual(node.data, {label: node.data.label, modelId: spec.id, prompt: 'ocean', durationSeconds: 5, status: 'idle', toolParams: {audio: true}});
      assert.notEqual(node.data.toolParams, source.data.toolParams);
    }
    const plan = runPreview(batch.nodes, batch.edges, [spec], 'reuse');
    assert.deepEqual(plan.ids, ids);
    assert.equal(plan.estimate, count * 0.72);
    assert.ok(variationScopeMatches(batch, [source], edges, ids));
    assert.ok(!variationScopeMatches(batch, [source], edges, [source.id, ...ids]));
    assert.ok(!variationScopeMatches(batch, [source], edges.slice(1), ids));
    assert.ok(!variationScopeMatches(batch, [], edges, ids));
    const live = {current: [source]}, wires = {current: edges};
    const merged = appendVariationGraph(live, wires, batch.nodes, batch.edges);
    assert.equal(live.current, merged.nodes);
    assert.deepEqual(merged.nodes, [source, ...batch.nodes]);
    assert.deepEqual(wires.current, [...edges, ...batch.edges]);
  }
  assert.deepEqual([source, edges], original);
});

test('variation preview allows cancellation and only confirms the quoted IDs', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, React, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.getElementById('root')!);
  const batch = stageVideoVariations([source], edges, [spec], source.id, 2)!;
  const calls: string[][] = [];
  const show = () => root.render(React.createElement(CanvasRunPreview, {
    nodes: batch.nodes, edges: batch.edges, models: [spec], locked: new Set<string>(), isZh: false, variations: true,
    onClose: () => root.render(null), onRun: ids => { calls.push(ids); },
  }));
  try {
    await act(async () => show());
    assert.match(document.body.textContent!, /\$1\.4400/);
    assert.equal(document.querySelector('select'), null);
    await act(async () => document.querySelector('button')!.click());
    assert.equal(document.querySelector('dialog'), null);
    assert.deepEqual(calls, []);
    await act(async () => show());
    await act(async () => document.querySelectorAll('button')[1].click());
    assert.deepEqual(calls, [batch.nodes.map(n => n.id)]);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});

test('invalid counts, unavailable models, busy nodes and non-video categories cannot be staged', () => {
  for (const count of [1, 2.5, 5]) assert.equal(stageVideoVariations([source], edges, [spec], source.id, count), null);
  for (const model of [{...spec, available: false}, {...spec, category: 'ffmpeg' as const}]) {
    assert.equal(stageVideoVariations([source], edges, [model], source.id, 2), null);
  }
  assert.equal(stageVideoVariations([{...source, data: {...source.data, status: 'running'}}], edges, [spec], source.id, 2), null);
});
