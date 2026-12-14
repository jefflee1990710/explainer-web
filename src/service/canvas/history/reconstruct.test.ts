import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasProject } from '@/model/canvas';
import { historyDiff, historySnapshot } from '@/service/canvas/history/diff';
import { graphFromHistorySnapshot, planCanvasRevision, type HistorySnapshot } from '@/service/canvas/history/reconstruct';

const project = {
  title: 'Now',
  nodes: [
    { id: 'n', type: 'prompt', position: { x: 0, y: 0 }, data: { text: 'new', status: 'completed' } },
    { id: 'm', type: 'model', position: { x: 40, y: 0 }, data: { prompt: 'draw', modelId: 'demo' } },
  ],
  edges: [{ id: 'e', source: 'n', sourceHandle: 'output', target: 'm', targetHandle: 'prompt' }],
  groups: [{ id: 'g', title: 'Team', color: 'lime', kind: 'explainer', memberIds: ['n', 'm'], params: { characterId: 'c' } }],
} as unknown as CanvasProject;

test('history graph keeps the editable picture and drops job receipts', () => {
  const graph = graphFromHistorySnapshot(historySnapshot(project) as HistorySnapshot, project.groups);
  assert.ok(graph);
  assert.equal(graph.nodes.find((node) => node.id === 'n')?.data.text, 'new');
  assert.equal(graph.nodes.find((node) => node.id === 'n')?.data.status, undefined);
  assert.equal(graph.edges[0].sourceHandle, 'output');
  assert.equal(graph.groups[0].kind, 'explainer');
  assert.equal(graph.groups[0].params?.characterId, 'c');
  assert.deepEqual(graph.groups[0].memberIds, ['n', 'm']);
});

test('rewinding later revisions restores the older canvas', () => {
  const older = {
    ...project,
    title: 'Then',
    nodes: project.nodes.map((node) => node.id === 'n' ? { ...node, position: { x: 12, y: 0 }, data: { text: 'old' } } : node),
    groups: [{ ...project.groups![0], title: 'Old team' }],
  };
  const plan = planCanvasRevision(project, 2, 1, [{ version: 2, changes: historyDiff(older, project) }]);
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.graph.title, 'Then');
  assert.equal(plan.graph.nodes.find((node) => node.id === 'n')?.data.text, 'old');
  assert.equal(plan.graph.nodes.find((node) => node.id === 'n')?.position.x, 12);
  assert.equal(plan.graph.groups[0].title, 'Old team');
  assert.equal(plan.graph.groups[0].kind, 'explainer');
});

test('a truncated or missing revision cannot be reconstructed', () => {
  assert.equal(planCanvasRevision(project, 2, 1, [{ version: 2, changes: [], detailsTruncated: true }]).ok, false);
  const gap = planCanvasRevision(project, 3, 1, [{ version: 3, changes: [] }]);
  assert.equal(gap.ok, false);
  if (!gap.ok) assert.equal(gap.reason, 'gap');
  const snapshot = structuredClone(historySnapshot(project)) as HistorySnapshot & { nodes: { n: { type: string } } };
  snapshot.nodes.n.type = 'nope';
  assert.equal(graphFromHistorySnapshot(snapshot, project.groups), null);
});
