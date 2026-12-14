import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { CanvasNode } from '@/model/canvas';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { CANVAS_AGENT_TOOL_HANDLERS as T, buildCanvasAgentTools } from './tools';
import { addNode, createWorkingGraph } from './working-graph';

function model(id: string, modelId: string, toolParams = {}): CanvasNode {
  return { id, type: 'model', position: { x: 0, y: 0 }, data: { modelId, toolParams } };
}
function graph(...nodes: CanvasNode[]) {
  return createWorkingGraph({ nodes, edges: [], assets: [], catalog: STATIC_CANVAS_MODELS,
    characters: [{ id: 'jim', name: 'Jim', previewUrl: 'jim.jpg' }] });
}
const voice = model('voice', 'scro:tts');
const director = model('dir', 'scro:explainer', { plannerMode: true });

for (const modelId of ['scro:explainer', 'scro:talking-head', 'scro:swap', 'scro:teleport']) {
  it(`excludes ${modelId} from discovery, single, batch and raw creation`, () => {
    const g = graph();
    const { models } = T.list_models(g) as { models: string[] };
    assert.ok(!models.some(line => line.startsWith(`${modelId} |`)));
    assert.ok(T.add_model_node(g, { modelId, prompt: 'Hello' }).error);
    assert.ok(T.batch_add_nodes(g, { nodes: [{ modelId: 'scro:tts' }, { modelId, prompt: 'Hello' }] }).error);
    assert.ok(addNode(g, 'model', { modelId }).error);
    assert.deepEqual([g.nodes, g.edges, g.ops, g.addedNodes], [[], [], [], 0]);
  });
  it(`rejects mixed run and rerun requests for ${modelId}`, () => {
    const g = graph(voice, model('d', modelId));
    for (const mode of ['run', 'rerun'] as const) {
      assert.ok(T.request_execution(g, { nodeIds: ['voice', 'd'], mode }).error);
      assert.equal(g.executionRequest, undefined);
    }
    assert.ok(T.request_execution(g, { nodeIds: ['voice'], mode: 'run' }).confirmationRequired);
  });
}
it('rejects Talking Head via schema and direct handler', () => {
  const g = graph();
  const input = { tool: 'talking-head', prompt: 'Hello', characterId: 'jim' } as const;
  const schema = buildCanvasAgentTools(g).add_scro_group.inputSchema as { safeParse(input: unknown): { success: boolean } };
  assert.equal(schema.safeParse(input).success, false);
  assert.ok(T.add_scro_group(g, input).error);
  assert.deepEqual(g.ops, []);
});
it('rejects indirect replanning through generic updates and legacy replacement', () => {
  const g = graph(voice, director);
  assert.ok(T.batch_update_nodes(g, { updates: [{ nodeId: 'voice', prompt: 'changed' }, { nodeId: 'dir', prompt: 'changed' }] }).error);
  assert.ok(T.update_node(g, { nodeId: 'dir', toolParams: { language: 'en' } }).error);
  assert.ok(T.replace_group(g, { nodeId: 'dir', prompt: 'changed' }).error);
  assert.deepEqual(g.nodes, [voice, director]);
  assert.deepEqual(g.ops, []);
});
it('rejects injected cards, id reuse, duplicate cards, planner flags and replan requests at commit', async () => {
  const { assertNoNewDirectors } = await import('./director-policy');
  const base = [voice, director];
  assertNoNewDirectors(base, [voice]);
  assertNoNewDirectors(base, [model('dir', 'scro:explainer', { plannerMode: true, textStyleId: 'chalk' })]);
  for (const next of [[director, director], [model('voice', 'scro:explainer')], [model('dir', 'scro:talking-head')],
    [model('new', 'scro:swap')], [model('new', 'scro:teleport')], [model('voice', 'scro:tts', { directorMode: true })],
    [model('voice', 'scro:tts', { plannerMode: true })], [model('dir', 'scro:explainer', { plannerMode: true, replanRequested: true })]]) {
    assert.throws(() => assertNoNewDirectors(base, next), /director/i);
  }
});
