import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasNode, CanvasNodeData } from '@/model/canvas';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { createWorkingGraph } from './working-graph';
import { checkWorkflow, workflowTools } from './workflow-tools';

function model(id: string, modelId: string, data: CanvasNodeData = {}): CanvasNode {
  return { id, type: 'model', position: { x: 0, y: 0 }, data: { modelId, ...data } };
}
function graph(...nodes: CanvasNode[]) {
  return createWorkingGraph({ nodes, edges: [], catalog: STATIC_CANVAS_MODELS, assets: [] });
}
const opts = { toolCallId: 'test', messages: [], context: {} };
const voice = model('voice', 'scro:tts', { prompt: 'one two three four five six seven eight nine ten' });
const clip = model('clip', 'minimax:MiniMax-H3', { prompt: 'city', aspectRatio: '16:9', durationSeconds: 5 });

test('workflow validation explains Seedance mixed-mode wiring before execution', async () => {
  const g = graph(model('clip', 'openrouter:bytedance/seedance-2.5', { prompt: 'walk' }),
    { id: 'photo', type: 'media', position: { x: 0, y: 0 }, data: { mediaKind: 'image', mediaUrl: 'https://example.com/photo.png' } });
  g.edges.push(...['startImage', 'refImages'].map(targetHandle => ({
    id: targetHandle, source: 'photo', sourceHandle: 'output', target: 'clip', targetHandle,
  })));
  const result = await workflowTools(g).validate_workflow.execute!({ finalNodeId: 'clip', nodeIds: ['clip'] }, opts);
  assert.match(JSON.stringify(result), /Seedance input modes are mutually exclusive/);
  assert.match(JSON.stringify(result), /Remove the conflicting connections/);
});

test('postflight checks affected models only, including targets of deleted edges', () => {
  const g = graph(model('old', 'missing'), model('mux', 'ffmpeg:audio-mux'));
  assert.deepEqual(checkWorkflow(g), []);
  g.initialEdges = [{ id: 'e', source: 'v', target: 'mux', sourceHandle: 'output', targetHandle: 'video' }];
  g.ops.push({ kind: 'remove_edge', edgeId: 'e' });
  const issues = checkWorkflow(g).join(' ');
  assert.match(issues, /mux.*video/i);
  assert.doesNotMatch(issues, /old/);
});

test('requested output rejects disconnected narration, wrong ratio, length, title and character', async () => {
  const g = graph(voice, clip);
  const before = JSON.stringify(g);
  const result = await workflowTools(g).validate_workflow.execute!({ finalNodeId: 'clip', nodeIds: ['voice', 'clip'], aspectRatio: '9:16', durationSeconds: 10, title: 'Hello', characterId: 'mia', narration: 'one two' }, opts);
  for (const issue of [/orphan/i, /aspectRatio/i, /duration/i, /title/i, /character/i, /verbatim/i]) assert.match(JSON.stringify(result), issue);
  assert.equal(JSON.stringify(g), before);
});

test('uses wired transcript, tolerates pending generated sources and checks speech timing', async () => {
  const g = graph(voice, clip, model('mux', 'ffmpeg:audio-mux'));
  g.edges.push({ id: 'v', source: 'clip', sourceHandle: 'output', target: 'mux', targetHandle: 'video' },
    { id: 'a', source: 'voice', sourceHandle: 'output', target: 'mux', targetHandle: 'refAudio' });
  const validate = workflowTools(g).validate_workflow.execute!;
  assert.match(JSON.stringify(await validate({ finalNodeId: 'mux', narration: voice.data.prompt }, opts)), /"ok":true/);
  g.nodes[0].data.prompt = 'long '.repeat(50);
  assert.match(JSON.stringify(await validate({ finalNodeId: 'mux' }, opts)), /timing/i);
});

test('flags invalid params, redundant nodes, director replan and missing talking head identity', async () => {
  const g = graph(voice, { ...voice, id: 'copy' }, model('d', 'scro:talking-head', { prompt: 'hello', toolParams: { plannerMode: true, replanRequested: true } }), model('bad', 'scro:tts', { toolParams: { language: 'bad' } }));
  const result = JSON.stringify(await workflowTools(g).validate_workflow.execute!({}, opts));
  for (const issue of [/redundant/i, /characterId/, /replanRequested/, /language/]) assert.match(result, issue);
});

test('rejects invalid preset and reports failed director state without exposing plan error text', async () => {
  const g = graph(model('audio', 'scro:tts', { prompt: 'Hi', presetId: 'bad' }), model('d', 'scro:explainer', { prompt: 'clouds', toolParams: { plannerMode: true, planStatus: 'failed', planError: 'private details' } }));
  const result = JSON.stringify(await workflowTools(g).validate_workflow.execute!({}, opts));
  assert.match(result, /presetId/);
  assert.match(result, /failed/);
  assert.doesNotMatch(result, /private details/);
});

test('cost advisor separates reusable outputs from stale ones without changing estimates or execution', async () => {
  const completed = {status:'completed',outputUrl:'existing'} as const;
  const g = graph(model('keep','scro:tts',completed), model('old','scro:tts',{...completed, staleOutputUrl:'existing'}), voice);
  const result = await workflowTools(g).estimate_workflow_cost.execute!({nodeIds:['keep','old','keep']},opts);
  assert.ok('breakdown' in result);
  assert.equal(result.totalUsd, 0.04);
  assert.deepEqual(result.advice.reusableNodeIds,['keep']);
  assert.equal(result.advice.runKnownSubtotalUsd,0.02);
  assert.equal(result.advice.largestKnownRunNodeId,'old');
  assert.equal(g.executionRequest,undefined);
});

test('deduplicates selected jobs, prices free edits and separates unknown prices from known subtotal', async () => {
  const text = STATIC_CANVAS_MODELS.find(s => s.category === 'text')!;
  const g = graph(voice, model('edit', 'ffmpeg:concat'), model('text', text.id), model('other', 'scro:tts'));
  const before = JSON.stringify(g);
  const result = await workflowTools(g).estimate_workflow_cost.execute!({ nodeIds: ['voice', 'voice', 'edit', 'text', 'missing'] }, opts);
  assert.ok('breakdown' in result);
  const { textCeiling } = await import('@/service/canvas/catalog/text-token-price');
  const hold = textCeiling(text.id);
  assert.equal(result.knownSubtotalUsd, Math.round((0.02+hold)*10000)/10000);
  assert.equal(result.totalUsd, null);
  assert.deepEqual(result.breakdown.map(row => row.costUsd), [0.02, 0, hold, null]);
  assert.equal(JSON.stringify(g), before);
});
