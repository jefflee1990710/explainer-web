import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findCanvasModel, STATIC_CANVAS_MODELS } from '../catalog/model-catalog';
import { resolveNodeInputs } from '../core/graph';
import { quotePixelRun, syncPixelGraph } from '../core/pixel-explainer/graph';
import { readPixelSettings } from '../core/pixel-explainer/plan';
import { finish, sampleBuild, sampleDraft, samplePlan } from '../core/pixel-explainer/plan.fixture';
import type { CanvasExecutorDeps } from '../execution/jobs/deps';
import { prepareCanvasQuote } from '../execution/jobs/prepare-quote';
import { canvasProviderAdapter } from '../execution/providers';
import { generatePixelPlan, PixelRefusal, suggestPixelTopics } from './pixel-explainer';

const { brief } = sampleDraft();

test('planning retries one invalid plan and stops on refusal', async () => {
  const replies: unknown[] = [samplePlan(2), samplePlan(1)];
  const plan = await generatePixelPlan(brief, async prompt => { assert.match(prompt, /How clocks work/); return replies.shift(); });
  assert.equal(plan.title, 'The lost clock');
  let calls = 0;
  await assert.rejects(generatePixelPlan(brief, async () => { calls++; return {}; }));
  assert.equal(calls, 2);
  await assert.rejects(generatePixelPlan(brief, async () => ({ refused: 'No gambling.' })), PixelRefusal);
  const idea = { title: 'T', idea: 'I', turn: 'W' };
  assert.equal((await suggestPixelTopics('', 'en', async () => ({ ideas: Array(6).fill(idea) }))).length, 5);
});

test('providers accept every child at the price shown on the card', async () => {
  for (const duration of [20, 90] as const) for (const quality of ['480p', '1080p'] as const) {
    const settings = { ...readPixelSettings({}), quality };
    const sync = syncPixelGraph({ nodes: [], edges: [] }, sampleDraft(duration), settings, { ...sampleBuild, video: true }, { zh: true })!;
    const nodes = finish(sync.nodes, sync.children);
    let total = 0;
    for (const node of nodes) {
      const spec = findCanvasModel(node.data.modelId!)!;
      const { inputs } = resolveNodeInputs(node.id, nodes, sync.edges);
      const check = canvasProviderAdapter(spec.provider)?.validateInputs?.(spec, node, inputs);
      assert.ok(!check || check.ok, JSON.stringify(check));
      const quote = await prepareCanvasQuote({ node, spec, activeSpec: spec, inputs, activeInputs: inputs, catalog: [...STATIC_CANVAS_MODELS], clerkUserId: 'u' }, {} as CanvasExecutorDeps);
      assert.ok(quote.ok);
      total += quote.costUsd;
    }
    assert.ok(Math.abs(total - quotePixelRun(sync, sync.children, STATIC_CANVAS_MODELS).usd) < 1e-6);
  }
});
