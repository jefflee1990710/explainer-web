import assert from 'node:assert/strict';
import test from 'node:test';
import { revisionViewFromGraph } from '@/service/canvas/history/reconstruct';
import { toFlowEdges } from './workspace/canvas-graph-state';
import { STATIC_CANVAS_MODELS } from '@/service/canvas/catalog/model-catalog';

test('history view preserves saved node data, IDs and ports for the live renderer', () => {
  const view = revisionViewFromGraph(2, 3, {
    title: 'Saved canvas',
    nodes: [
      { id: 'prompt', type: 'prompt', position: { x: 10, y: 20 }, data: { prompt: 'Saved prompt', label: 'Saved title' } },
      { id: 'model', type: 'model', position: { x: 400, y: 20 }, data: { modelId: 'saved-model' } },
    ],
    edges: [{ id: 'wire', source: 'prompt', target: 'model', sourceHandle: 'text', targetHandle: 'prompt' }],
    groups: [{ id: 'g', title: 'Director', color: 'lime', kind: 'explainer', collapsed: true, memberIds: ['model'] }],
  });
  assert.equal(view.groups[0].kind, 'explainer');
  assert.equal(view.groups[0].collapsed, true);
  assert.equal(view.nodes[0].id, 'prompt');
  assert.deepEqual(view.nodes[0].data, { prompt: 'Saved prompt', label: 'Saved title' });
  assert.deepEqual(view.edges[0], { id: 'wire', source: 'prompt', target: 'model', sourceHandle: 'text', targetHandle: 'prompt' });
  assert.equal(view.nodes[1].data?.modelId, 'saved-model');
  const flowEdges = toFlowEdges(view.edges.map(edge => ({ ...edge, sourceHandle: edge.sourceHandle!, targetHandle: edge.targetHandle! })), view.nodes.map(node => ({ id: node.id, type: node.type as 'prompt' | 'model', position: { x: node.x, y: node.y }, data: node.data! })), STATIC_CANVAS_MODELS);
  assert.equal(flowEdges[0].sourceHandle, 'text');
  assert.equal(flowEdges[0].targetHandle, 'prompt');
  assert.deepEqual(flowEdges[0].style, { stroke: '#c6f24b', strokeWidth: 2 });
});
