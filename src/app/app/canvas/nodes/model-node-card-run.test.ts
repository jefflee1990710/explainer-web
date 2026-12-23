import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TEXT_STATIC_MODELS } from '@/service/canvas/catalog/text-models';
import { ModelNodeCardRun } from './model-node-card-run';
import { findCanvasModel } from '@/service/canvas/catalog/model-catalog';
import { reservedFlowNodes } from '../groups/group-run-state';
import { upstreamRunState } from '@/service/canvas/core/upstream';
import type { CanvasNode } from '@/model/canvas';
import type { ModelNodeCardView } from './model-node-card-view';
import { pendingFlowWriters } from '@/service/canvas/core/execution-monitor';
import { FFMPEG_SEQUENCE_MODEL } from '@/service/canvas/catalog/ffmpeg-sequence-model';

test('paused normal cards explain the outage instead of offering Run', () => {
  const spec = { ...findCanvasModel('scro:normal-estimation')!, available: false };
  for (const isZh of [true, false]) {
    const html = renderToStaticMarkup(createElement(ModelNodeCardRun, { spec, isZh, canRun: true } as ModelNodeCardView));
    assert.match(html, isZh ? /已暫停/ : /paused/);
    assert.doesNotMatch(html, /<button/);
  }
});

test('failed Sequence can retry with six settled sources while another branch is pending', () => {
  const sources: CanvasNode[] = Array.from({ length: 6 }, (_, i) => ({
    id: `clip${i}`, type: 'model', position: { x: 0, y: 0 },
    data: { status: 'completed', outputUrl: `${i}.mp4` },
  }));
  const id = 'sequence';
  const edges = sources.map(({ id: source }) => ({ id: source, source, target: id, sourceHandle: 'output', targetHandle: 'videos' }));
  const run = { flowRunId: 'flow', status: 'running' as const, currentWave: 2, totalWaves: 3,
    nodeIds: [...sources.map(n => n.id), id, 'other'], failedNodeIds: [id], pendingNodeIds: ['other'] };
  const data = { modelId: FFMPEG_SEQUENCE_MODEL.id, status: 'failed' as const, outputUrl: 'old.mp4', staleOutputUrl: 'old.mp4' };
  const nodes: CanvasNode[] = [...sources, { id, type: 'model', data, position: { x: 0, y: 0 } }];
  function render(pendingNodeIds = run.pendingNodeIds) {
    const runs = [{ ...run, pendingNodeIds }];
    const upstreamState = upstreamRunState(nodes, edges, id, new Set(pendingFlowWriters(runs).keys()));
    return renderToStaticMarkup(createElement(ModelNodeCardRun, {
      id, data, edges, status: data.status, spec: FFMPEG_SEQUENCE_MODEL, catalog: [FFMPEG_SEQUENCE_MODEL],
      canRun: !reservedFlowNodes(runs).has(id), upstreamState, missingRequiredLabels: [], pendingOutfits: [],
    } as unknown as ModelNodeCardView));
  }
  assert.match(render(), />Run</);
  assert.doesNotMatch(render(), /disabled/);
  sources[0].data.staleOutputUrl = '0.mp4';
  assert.match(render(), /Outdated upstream.*>Run with existing versions</);
  assert.doesNotMatch(render(), /disabled/);
  assert.match(render(['clip0']), /disabled.*Waiting for upstream/);
});

function button(upstreamState: ModelNodeCardView['upstreamState'], isZh = false, wait?: ModelNodeCardView['wait']) {
  const spec = TEXT_STATIC_MODELS[0];
  const view = {
    id: 'child', spec, data: { modelId: spec.id, prompt: 'Hello' }, catalog: TEXT_STATIC_MODELS,
    edges: [], canRun: !wait, status: wait ? 'queued' : 'idle', isBusy: !!wait, wait, onResolveWait: () => {},
    missingRequiredLabels: [], pendingOutfits: [], upstreamState, isZh,
  } as unknown as ModelNodeCardView;
  return renderToStaticMarkup(createElement(ModelNodeCardRun, view));
}

test('requires an explicit bilingual choice to reuse outdated inputs', () => {
  const versions = [{ id: 'img', outputUrl: 'old.png' }];
  assert.match(button(versions), /Outdated upstream outputs: 1.*>Run with existing versions</);
  assert.doesNotMatch(button(versions), /disabled|Run Anyway/);
  assert.match(button(versions, true), /上游輸出已過期.*>沿用現有版本執行</);
  assert.match(button(null), /disabled.*Waiting for upstream/);
  assert.match(button([]), />Run</);
  const wait = { flowRunId: 'flow', blockers: [{id: 'img', reason: 'outdated' as const}], canResolve: true };
  const queued = button(versions, false, { ...wait, outdatedInputs: versions });
  assert.match(queued, /Upstream Outdated, Run Anyway/);
  assert.match(queued, /Cancel Waiting/);
  assert.doesNotMatch(queued, /animate-spin|disabled=/);
  assert.match(button(null, false, wait), /Needs Attention/);
  assert.doesNotMatch(button(null, false, { ...wait, canResolve: false }), /Cancel Waiting|Run Anyway/);
});
