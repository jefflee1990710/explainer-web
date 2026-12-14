import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvasGroupSchema, type CanvasNode, type CanvasProject } from '@/model/canvas';
import { modelPromptVars, readConnectedPromptText } from '@/service/canvas/core/graph';
import { ensureSettingsNodes } from '@/service/canvas/legacy/explainer-settings-migrate';
import { applyCanvasAgentOps } from './apply-ops';
import { buildCanvasAgentTools, CANVAS_AGENT_TOOL_HANDLERS as T } from './tools';
import { createWorkingGraph } from './working-graph';

const nodeId = 'exp-abc123-director';
const frame = 'exp-abc123-frame-1';
const position = { x: 0, y: 0 };
function fixture(talking = false) {
  const clips = [{ clipNumber: 1, framePrompt: 'Scene {{text_style}}', videoPrompt: 'pan', spokenLine: 'hello' }];
  if (talking) clips.push({ clipNumber: 2, framePrompt: '', videoPrompt: 'nod', spokenLine: 'bye' });
  const nodes: CanvasNode[] = [
    { id: nodeId, type: 'model', position, data: { modelId: talking ? 'scro:talking-head' : 'scro:explainer', prompt: 'topic',
      toolParams: { plannerMode: true, plan: { clips, plannerVideoId: 'abc123', plannedWith: {} } } } },
    { id: frame, type: 'model', position, data: { outputUrl: 'https://example.com/image', modelId: 'google:gemini-3-pro-image' } },
    { id: 'other', type: 'model', position, data: { prompt: 'edited', toolParams: { promptEdited: true } } },
  ];
  const edges = [frame, 'other'].map(target => ({ id: target + '-wire', source: nodeId, sourceHandle: 'clip-1-frame', target, targetHandle: 'prompt' }));
  const g = createWorkingGraph({ nodes, edges, assets: [], catalog: [] });
  if (talking) g.groups[0]!.kind = 'talking-head';
  return g;
}

for (const talking of [false, true]) test(`detach preserves native inputs, fan-out, unwired text, edits and replay (talking=${talking})`, async () => {
  const g = fixture(talking);
  const before = structuredClone({ nodes: g.nodes, edges: g.edges, groups: g.groups });
  const vars = modelPromptVars(frame, g.nodes, g.edges);
  assert.ok(buildCanvasAgentTools(g).detach_director);
  assert.equal(T.detach_director(g, { nodeId }).ok, true);
  assert.deepEqual(g.nodes.slice(0, 2), before.nodes.slice(1));
  assert.equal(readConnectedPromptText(frame, g.nodes, g.edges), 'Scene {{text_style}}');
  assert.deepEqual(modelPromptVars(frame, g.nodes, g.edges), vars);
  assert.equal(new Set(g.edges.filter(e => e.targetHandle === 'prompt').map(e => e.source)).size, 1);
  assert.deepEqual(g.nodes.filter(n => n.type === 'prompt').map(n => n.data.text).sort(),
    ['topic', 'Scene {{text_style}}', 'pan', 'hello', ...(talking ? ['nod', 'bye'] : [])].sort());
  assert.deepEqual(applyCanvasAgentOps(before, g.ops), { skipped: 0, graph: { nodes: g.nodes, edges: g.edges, groups: g.groups } });
  const saved = { nodes: g.nodes, edges: g.edges, groups: g.groups.map(group => canvasGroupSchema.parse(group)) } as CanvasProject;
  assert.equal(saved.groups![0]!.kind, 'custom');
  assert.equal(await ensureSettingsNodes(saved), saved);
});

test('a director moved out of its expansion does not return on reload', async () => {
  const g = fixture();
  g.groups[0]!.memberIds = [frame];
  assert.equal(T.detach_director(g, { nodeId }).ok, true);
  assert.equal(g.groups[0]!.kind, 'custom');
  const saved = { nodes: g.nodes, edges: g.edges, groups: g.groups } as CanvasProject;
  assert.equal(await ensureSettingsNodes(saved), saved);
});

test('target variables still override clip style and a duplicate id aborts the entire operation', () => {
  const g = fixture();
  g.nodes.push({ id: 'vars', type: 'settings', position, data: { settings: { vars: { text_style: 'mine' } } } });
  g.edges.push({ id: 'custom', source: 'vars', sourceHandle: 'output', target: frame, targetHandle: 'settings' });
  g.nextId = () => 'duplicate';
  const before = JSON.stringify(g);
  assert.ok('error' in T.detach_director(g, { nodeId }));
  assert.equal(JSON.stringify(g), before);
  let index = 0;
  g.nextId = () => String(++index);
  assert.equal(T.detach_director(g, { nodeId }).ok, true);
  assert.deepEqual(modelPromptVars(frame, g.nodes, g.edges), { text_style: 'mine' });
});

test('the existing turn budget is enforced before conversion', () => {
  const g = fixture();
  g.addedNodes = 19;
  const before = JSON.stringify(g);
  assert.ok('error' in T.detach_director(g, { nodeId }));
  assert.equal(JSON.stringify(g), before);
});

test('deleting a moved legacy director cannot leave behind a recoverable frame group', () => {
  const g = fixture();
  g.groups[0]!.memberIds = [frame];
  g.edges = [];
  assert.ok('error' in T.delete_node(g, { nodeId }));
});

test('invalid, planning and busy graphs remain untouched', () => {
  for (const reason of ['wire', 'busy', 'planning', 'missing']) {
    const g = fixture();
    if (reason === 'wire') g.edges[0]!.sourceHandle = 'clip-9-frame';
    if (reason === 'busy') g.nodes[1]!.data.status = 'running';
    if (reason === 'planning') g.nodes[0]!.data.toolParams!.planStatus = 'planning';
    if (reason === 'missing') delete g.nodes[0]!.data.toolParams!.plan;
    const snapshot = () => JSON.stringify(g);
    const before = snapshot();
    assert.ok('error' in T.detach_director(g, { nodeId }));
    assert.equal(snapshot(), before);
  }
});

test('single and partial batch deletion cannot strand clip consumers, full deletion still works', () => {
  const g = fixture();
  assert.ok('error' in T.delete_node(g, { nodeId }));
  assert.ok('error' in T.batch_delete_nodes(g, { nodeIds: [frame, nodeId] }));
  assert.equal(g.ops.length, 0);
  assert.equal(g.nodes.length, 3);
  assert.equal(T.batch_delete_nodes(g, { nodeIds: [nodeId, frame, 'other'] }).ok, true);
  assert.equal(g.nodes.length, 0);
});
