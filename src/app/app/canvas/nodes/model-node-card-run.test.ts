import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TEXT_STATIC_MODELS } from '@/service/canvas/catalog/text-models';
import { ModelNodeCardRun } from './model-node-card-run';
import type { ModelNodeCardView } from './model-node-card-view';

function button(upstreamState: ModelNodeCardView['upstreamState'], isZh = false, wait?: ModelNodeCardView['wait']) {
  const spec = TEXT_STATIC_MODELS[0];
  const view = {
    id: 'child', spec, data: { modelId: spec.id, prompt: 'Hello' }, catalog: TEXT_STATIC_MODELS,
    edges: [], canRun: !wait, status: wait ? 'queued' : 'idle', isBusy: !!wait, wait, onResolveWait: () => {},
    missingRequiredLabels: [], pendingOutfits: [], upstreamState, isZh,
  } as unknown as ModelNodeCardView;
  return renderToStaticMarkup(createElement(ModelNodeCardRun, view));
}

test('shows enabled bilingual Run Anyway before the first click only for outdated inputs', () => {
  const versions = [{ id: 'img', outputUrl: 'old.png' }];
  assert.match(button(versions), /Upstream Outdated, Run Anyway/);
  assert.doesNotMatch(button(versions), /disabled/);
  assert.match(button(versions, true), /上游已過期，仍要執行/);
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
