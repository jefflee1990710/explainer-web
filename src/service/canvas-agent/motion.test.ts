import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvasNodeSchema } from '@/model/canvas';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';
import { MOTION_STATIC_MODELS, motionCostUsd } from '@/service/canvas/catalog/motion-models';
import { createWorkingGraph } from './working-graph';
import { CANVAS_AGENT_TOOL_HANDLERS as T } from './tools';
import { workflowTools } from './workflow-tools';
import { inspectWorkflow } from './workflow-validation';
import { scdlTools } from './scdl-tools';

function setup() {
  return createWorkingGraph({ catalog: STATIC_CANVAS_MODELS, assets: [], edges: [], nodes: [
    { id: 'ref', type: 'media', position: { x: 0, y: 0 }, data: { mediaKind: 'image', mediaUrl: 'https://private.example/input' } },
  ] });
}

test('all seven motion tools list, persist, validate and quote 4:5 without running', async () => {
  assert.equal(MOTION_STATIC_MODELS.length, 7);
  for (const spec of MOTION_STATIC_MODELS) {
    const g = setup();
    const models = T.list_models(g).models as string[];
    assert.match(models.find(s => s.startsWith(`${spec.id} |`)) ?? '', /\$.*4:5/);
    const durationSeconds = spec.supportsDuration ? 8 : undefined;
    const result = T.add_model_node(g, { modelId: spec.id, prompt: 'Draw a dot', aspectRatio: '4:5', durationSeconds,
      wires: [{ sourceId: 'ref', targetPort: 'refImages' }], toolParams: { motionFps: 30, motionBackground: '#eee' } });
    assert.equal(result.error, undefined, spec.id);
    const nodeId = String(result.nodeId);
    const node = canvasNodeSchema.parse(g.nodes.find(n => n.id === nodeId));
    assert.equal(node.data.aspectRatio, '4:5');
    const type = spec.supportsDuration ? 'video' : 'image';
    assert.equal(node.data.resolution, type === 'video' ? '720p' : '2k');
    assert.deepEqual(inspectWorkflow(g, { finalNodeId: nodeId, outputType: type, aspectRatio: '4:5', durationSeconds }).issues, []);
    const estimate = workflowTools(g).estimate_workflow_cost.execute as unknown as (args: object) => Promise<{ totalUsd: number | null }>;
    assert.equal((await estimate({})).totalUsd, motionCostUsd(type, node.data.resolution, durationSeconds));
    assert.equal(g.executionRequest, undefined);
    assert.equal(T.request_execution(g, { nodeIds: [nodeId], mode: 'run' }).confirmationRequired, true);
    assert.equal(node.data.status, 'idle');
  }
});

test('invalid motion drafts and updates do not silently change duration or bypass the editor', () => {
  const g = setup();
  for (const input of [{ durationSeconds: 31 }, { durationSeconds: 1.5 }, { toolParams: { motionLocal: true } },
    { toolParams: { motionFps: 25 } }, { toolParams: { motionScene: {} } }, { toolParams: { motionBackground: 'red' } }]) {
    assert.ok(T.add_model_node(g, { modelId: 'scro:svg-animation', prompt: 'Dot', ...input }).error);
  }
  assert.equal(g.nodes.length, 1);
  for (const modelId of ['scro:ui-animation', 'scro:svg-refine']) {
    const result = T.add_model_node(g, { modelId, prompt: 'Dot' });
    assert.match(String(result.error), /refImages/);
    assert.ok(inspectWorkflow(g, { finalNodeId: String(result.nodeId) }).issues.some(s => s.includes('refImages')));
  }
});

test('editing a scene preserves artwork, exits local mode and exposes only bounded summaries', async () => {
  const g = setup();
  const nodeId = 'animation';
  const url = 'https://private.example/asset';
  const scene = { elements: Array.from({ length: 40 }, (_, i) => ({ id: `label${i}`, type: 'text', text: url + 'x'.repeat(1000) })) };
  g.nodes.push({ id: nodeId, type: 'model', position: { x: 1, y: 0 }, data: {
    modelId: 'scro:svg-animation', prompt: 'Dot', outputUrl: url, status: 'completed',
    motionArtwork: { scene, svgUrl: url, firstUrl: url, lastUrl: url, underlayUrl: url },
    toolParams: { motionLocal: true, motionScene: scene, motionData: url },
  } });
  const detail = T.get_node_detail(g, { nodeId });
  assert.equal((detail.motion as { elementCount: number }).elementCount, 40);
  const read = scdlTools(g).read_scdl.execute as (args: object) => Promise<unknown>;
  for (const view of [detail, T.get_canvas(g), T.get_execution_status(g, {}), await read({}), await read({ nodeIds: [nodeId] })]) {
    const value = JSON.stringify(view);
    assert.doesNotMatch(value, /private\.example|motionScene|motionArtwork|label39|xxxxx/);
    assert.ok(value.length < 5000);
  }
  for (const input of [{ durationSeconds: 31 }, { toolParams: { motionScene: {} } }, { toolParams: { motionLocal: true } }]) {
    assert.ok(T.update_node(g, { nodeId, ...input }).error);
  }
  assert.equal(g.ops.length, 0);
  assert.equal(T.update_node(g, { nodeId, toolParams: { motionEdit: 'Move label1' }, aspectRatio: '4:5' }).ok, true);
  const data = g.nodes[1].data;
  assert.equal(data.toolParams?.motionLocal, false);
  assert.equal(data.toolParams?.motionEdit, 'Move label1');
  assert.deepEqual(data.toolParams?.motionScene, scene);
  assert.deepEqual(data.motionArtwork?.scene, scene);
  assert.equal(T.get_node_detail(g, { nodeId }).outdated, true);
  assert.equal(g.executionRequest, undefined);
});

test('SCDL edits apply instructions without replacing editor-owned layers', async () => {
  const g = setup();
  const nodeId = 'dot';
  const motionScene = { elements: [{ type: 'circle', r: 10 }] };
  g.nodes.push({ id: nodeId, type: 'model', position: { x: 0, y: 0 }, data: {
    modelId: 'scro:svg-image', prompt: 'Dot', toolParams: { motionScene, motionLocal: true },
  } });
  const tools = scdlTools(g);
  const call = (key: keyof typeof tools, input: object) =>
    (tools[key].execute as unknown as (args: object) => Promise<Record<string, unknown>>)(input);
  const { revision } = await call('read_scdl', {});
  const fieldsXml = '<field name="toolParams"><object><field name="motionEdit"><string>Make it blue</string></field></object></field>';
  const draft = await call('edit_scdl', { revision, edits: [{ nodeId, fieldsXml }] });
  assert.ok(draft.draftId, String(draft.error));
  assert.equal((await call('apply_scdl', { draftId: draft.draftId })).ok, true);
  assert.deepEqual(g.nodes[1].data.toolParams, { motionScene, motionLocal: false, motionEdit: 'Make it blue' });
});
