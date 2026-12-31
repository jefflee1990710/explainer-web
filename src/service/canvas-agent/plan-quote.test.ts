import test from 'node:test';
import assert from 'node:assert/strict';
import type { AppUser } from '@/model/user';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { estimateCanvasModelCostUsd } from '@/service/canvas/catalog/pricing';
import { runCanvasAgentTurn } from './loop';
import { executionBudget } from './planning-budget';
import { assessPlan, createPlanQuoter } from './plan-quote';
import { createWorkingGraph } from './working-graph';

const opts = { toolCallId: 'quote', messages: [], context: {} };
const base = { catalog: STATIC_CANVAS_MODELS, nodes: [], edges: [], assets: [], history: [], language: 'en' as const, message: 'Reduce workflow cost without changing duration' };
const budget = { spentUsd: 0 };
const voice = { modelId: 'scro:tts' };

test('over-budget 15s Kling draft returns a priced same-length Starter choice, never a substitution', async()=>{
  const result=await runCanvasAgentTurn({...base,budget:{...budget, flowUsd:1},message:'Make a 15-second Kling video ad',generate:async({tools})=>{
    await tools!.add_model_node.execute!({modelId:'higgsfield:kling-video/v4.5-preview',prompt:'A shoe',durationSeconds:5} as never,opts);
    return {text:'Made it',endedOnToolCalls:false};
  }});
  assert.deepEqual(result.ops,[]);
  assert.match(result.question?.question ?? '',/5\.319/);
  assert.match(result.question?.question ?? '',/0\.792/);
  assert.equal(result.question?.options.length,2);
});
const image = { modelId: 'openrouter:bytedance-seed/seedream-5-5', resolution: '1k' as const, referenceImages: 2 };

test('payer wallet includes active trial but not duplicate bonus; canvas spend and zero caps are respected', () => {
  const user = { creditUsd: 0.25, bonusCreditUsd: 0.15, trialCreditUsd: 0.5, trialExpiresAt: new Date(100) } as AppUser;
  const limits = { projectUsd: 1, flowUsd: 0.2, nodeUsd: 0.1 };
  const snapshot = executionBudget(user, limits, 0.9, new Date(99));
  assert.equal(snapshot.walletUsd, 0.75);
  assert.equal(snapshot.projectRemainingUsd, 0.1);
  assert.equal(executionBudget(user, limits, 1.1, new Date(100)).walletUsd, 0.25);
  const rows = [{ costUsd: 0.05, count: 2 }];
  assert.equal(assessPlan(rows, snapshot).affordable, true);
  const emptyWallet = executionBudget(null, limits, 0.9);
  assert.equal(assessPlan(rows, emptyWallet).affordable, true);
  for (const cap of ['projectRemainingUsd', 'flowUsd', 'nodeUsd']) {
    assert.equal(assessPlan(rows, { ...snapshot, [cap]: 0 }).affordable, false);
  }
  assert.equal(assessPlan(rows, snapshot, 0.0999).affordable, false);
});

test('compares same-duration mixed and generated options with live prices and repeated reference charges', async () => {
  const g = createWorkingGraph(base);
  const video = { modelId: 'openrouter:bytedance/seedance-2.5', durationSeconds: 5, timelineSeconds: 5, resolution: '720p' as const };
  const shared = [voice, { modelId: 'ffmpeg:sequence' }, { modelId: 'scro:auto-captions', durationSeconds: 15 }];
  const result = await createPlanQuoter(g, budget).quote.execute!({ targetSeconds: 15, options: [
    { tier: 'Starter', steps: [...shared, video, { ...image, count: 2 }, { modelId: 'ffmpeg:image-to-video', durationSeconds: 5, timelineSeconds: 5, count: 2 }, { modelId: 'ffmpeg:motion' }] },
    { tier: 'Premium', steps: [...shared, { ...video, count: 3 }] },
    { tier: 'Requested', steps: [video] },
  ] }, opts);
  assert.ok('results' in result);
  assert.equal(result.preferred, 'Starter', JSON.stringify(result));
  assert.equal(result.results[0].rows[4].costUsd, estimateCanvasModelCostUsd(base.catalog.find(m => m.id === image.modelId)!, image));
  assert.equal(result.results[2].affordable, false);
  assert.deepEqual(g.ops, []);
});

test('writer has a nonzero billing ceiling with or without canvas limits', async () => {
  for (const limits of [budget, { ...budget, nodeUsd: 1 }]) {
    const result = await createPlanQuoter(createWorkingGraph(base), limits).quote.execute!({ options: [{ tier: 'Requested', steps: [{ modelId: 'scene-writer' }, voice] }] }, opts);
    assert.ok('results' in result);
    assert.ok(result.results[0].subtotalUsd > 0.02);
    assert.equal(result.results[0].affordable,true);
    assert.equal(result.results[0].totalUsd,result.results[0].subtotalUsd);
  }
});

test('shared dependencies count once; valid outputs stop traversal and stale ones remain billable', async () => {
  const g = createWorkingGraph(base);
  for (const id of ['source', 'left', 'right']) {
    g.nodes.push({ id, type: 'model', position: { x: 0, y: 0 }, data: id === 'source' ? { ...voice, status: 'completed', outputUrl: 'saved' } : { modelId: 'ffmpeg:audio-mux' } });
    if (id !== 'source') g.edges.push({ id, source: 'source', target: id, sourceHandle: 'output', targetHandle: 'refAudio' });
  }
  for (const stale of [false, true]) {
    if (stale) g.nodes[0].data.staleOutputUrl = 'saved';
    const result = await createPlanQuoter(g, budget).quote.execute!({ options: [{ tier: 'Requested', steps: [], existingNodeIds: ['left', 'right'] }] }, opts);
    assert.ok('results' in result);
    assert.equal(result.results[0].totalUsd, stale ? 0.02 : 0);
  }
});

test('explicit duration and user ceiling override optimistic tool inputs', async () => {
  const g = createWorkingGraph({ ...base, message: 'Make a 15-second video, budget $0.01' });
  const result = await createPlanQuoter(g, budget).quote.execute!({ targetSeconds: 5, maxUsd: 1, options: [
    { tier: 'Requested', steps: [{ modelId: 'ffmpeg:image-to-video', durationSeconds: 5, timelineSeconds: 5 }] },
    { tier: 'Starter', steps: [voice, { modelId: 'ffmpeg:image-to-video', durationSeconds: 15, timelineSeconds: 15 }] },
  ] }, opts);
  assert.ok('results' in result);
  assert.equal(result.results[0].durationMatches, false);
  assert.equal(result.results[1].durationMatches, true);
  assert.equal(result.results[1].affordable, false);
  assert.equal(result.preferred, undefined);
});

test('Agent drafts require a prior complete matching quote; alternatives require human review', async () => {
  for (const mode of ['valid', 'missing', 'late', 'short', 'over']) {
    const result = await runCanvasAgentTurn({ ...base, budget, generate: async ({ tools, messages, system }) => {
      assert.doesNotMatch(JSON.stringify(messages.at(-1)), /walletUsd/);
      assert.match(system, /Starter and Premium/);
      const quote = () => tools!.quote_plan.execute!({ options: [{ tier: 'Starter', steps: [voice] }], maxUsd: mode === 'over' ? 0.01 : 1 } as never, opts);
      if (!['missing', 'late'].includes(mode)) await quote();
      await tools!.add_model_node.execute!({ ...voice, label: 'Voice', prompt: 'Welcome' } as never, opts);
      if (mode === 'late') await quote();
      if (mode === 'short') await tools!.add_model_node.execute!({ ...voice, label: 'More', prompt: 'Again' } as never, opts);
      return { text: 'Draft', endedOnToolCalls: false };
    } });
    if (mode === 'valid') assert.equal(result.requiresReview, true, mode);
    else assert.deepEqual(result.ops, [], mode);
    assert.equal(result.executionRequest, undefined);
  }
});

for (const approval of ['', 'Wait for approval', '等我核准']) test(`Agent respects budget approval on prompt edits: ${approval || 'direct'}`, async () => {
  const result = await runCanvasAgentTurn({ ...base, message: `改做自然啲對住鏡頭準備講野 ${approval}`, budget,
    nodes: [{ id: 'photo', type: 'model', data: { modelId: image.modelId, prompt: 'pose' }, position: { x: 0, y: 0 } }],
    generate: async ({ tools }) => {
      await tools!.update_node.execute!({ nodeId: 'photo', prompt: 'natural pose' } as never, opts);
      return { text: 'Updated', endedOnToolCalls: false };
    } });
  assert.equal(result.question, undefined);
  assert.equal(result.requiresReview, approval ? true : undefined);
  assert.equal(result.nodes[0].data.prompt, 'natural pose');
});
