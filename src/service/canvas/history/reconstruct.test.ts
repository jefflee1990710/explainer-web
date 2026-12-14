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
  const plan = planCanvasRevision(project, 2, 1, [{ version: 2, projectionVersion: 2, changes: historyDiff(older, project) }]);
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.graph.title, 'Then');
  assert.equal(plan.graph.nodes.find((node) => node.id === 'n')?.data.text, 'old');
  assert.equal(plan.graph.nodes.find((node) => node.id === 'n')?.position.x, 12);
  assert.equal(plan.graph.groups[0].title, 'Old team');
  assert.equal(plan.graph.groups[0].kind, 'explainer');
});

test('preview group reconstruction ignores live metadata and respects recorded empty members', () => {
  const snapshot = { ...historySnapshot(project), groups: { g: { id: 'g', title: 'Historical', color: 'lime', nodeIds: ['n'] } } };
  const changed = [{ ...project.groups![0], kind: 'swap' as const, memberIds: ['m'], params: { characterId: 'live' } }];
  const graph = graphFromHistorySnapshot(snapshot, changed, 'preview');
  assert.ok(graph);
  assert.equal(graph.groups[0].kind, 'custom');
  assert.equal(graph.groups[0].params, undefined);
  assert.deepEqual(graph.groups[0].memberIds, ['n']);
  assert.deepEqual(graph, graphFromHistorySnapshot(snapshot, project.groups, 'preview'));
  assert.deepEqual(graphFromHistorySnapshot({ ...snapshot, groups: { g: { id: 'g', nodeIds: [] } } }, changed, 'preview')?.groups, []);
  assert.deepEqual(graphFromHistorySnapshot({ ...snapshot, groups: { g: { id: 'g' } } }, changed, 'preview')?.groups, []);
  // Only restore may retain current members for legacy entries with no membership field.
  assert.deepEqual(graphFromHistorySnapshot({ ...snapshot, groups: { g: { id: 'g' } } }, changed)?.groups[0].memberIds, ['m']);
  assert.deepEqual(graphFromHistorySnapshot({ ...snapshot, groups: { g: { id: 'g', nodeIds: [] } } }, changed)?.groups, []);
});

test('new snapshots retain bounded group metadata and the planner renderer flag', () => {
  const source = { ...project, groups: [{ ...project.groups![0], collapsed: true }], edges: [], nodes: [{ ...project.nodes[1], data: { modelId: 'scro:talking-head', toolParams: { plannerMode: true, planDraft: true, planPayload: { secret: 'private' }, planStatus: 'planning' } } }] };
  const snapshot = historySnapshot(source);
  const graph = graphFromHistorySnapshot(snapshot, undefined, 'preview');
  assert.ok(graph);
  assert.equal(graph.groups[0].kind, 'explainer');
  assert.equal(graph.groups[0].collapsed, true);
  assert.deepEqual(graph.groups[0].params, { characterId: 'c' });
  assert.equal(graph.nodes[0].data.toolParams?.plannerMode, true);
  assert.equal(graph.nodes[0].data.toolParams?.planDraft, undefined);
  assert.ok(!JSON.stringify(snapshot).includes('private'));
  assert.ok(!JSON.stringify(snapshot).includes('planning'));
});

test('new projection revisions preserve recorded group metadata when rewound', () => {
  const older = { ...project, groups: [{ ...project.groups![0], collapsed: true }] };
  const newer = { ...project, groups: [{ ...project.groups![0], kind: 'swap' as const, collapsed: false }] };
  const plan = planCanvasRevision(newer, 2, 1, [{ version: 2, projectionVersion: 2, changes: historyDiff(older, newer) }], 'preview');
  assert.ok(plan.ok);
  assert.equal(plan.graph.groups[0].kind, 'explainer');
  assert.equal(plan.graph.groups[0].collapsed, true);
  assert.deepEqual(plan.graph.groups[0].params, { characterId: 'c' });
});

test('new metadata is not inferred through revisions recorded before its projection existed', () => {
  const plan = planCanvasRevision(project, 2, 1, [{ version: 2, changes: [] }], 'preview');
  assert.ok(plan.ok);
  assert.equal(plan.graph.groups[0].kind, 'custom');
  assert.equal(plan.graph.groups[0].params, undefined);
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
