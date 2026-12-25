import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvasNodeSchema, type CanvasNode } from '@/model/canvas';
import { publicGraph } from '../sharing/public';
import { applyRememberedJobOutput, mergeFlowPollNodeData } from './stale-outputs';
import { adoptServerPreview, applyCompletedJobOutputs, mergeCanvasNodeSnapshots, restoreBusyNodesFromCompletedJobs } from './graph/snapshots';

const motionArtwork = { scene: { title: 'private scene' }, svgUrl: 'https://private/art.svg' };
const node: CanvasNode = { id: 'n', type: 'model', position: { x: 0, y: 0 }, data: {
  modelId: 'scro:svg-image', aspectRatio: '4:5', outputUrl: 'image.png', outputKind: 'image',
  status: 'completed', lastJobId: 'j', motionArtwork,
} };

test('only a matching server preview supplies artwork, never client or public graph data', () => {
  assert.deepEqual(canvasNodeSchema.parse(node), node);
  const forged = { ...node, data: { ...node.data, motionArtwork: { scene: 'forged' } } };
  assert.deepEqual(mergeCanvasNodeSnapshots([node], [forged])[0].data.motionArtwork, motionArtwork);
  assert.equal(mergeCanvasNodeSnapshots([], [forged])[0].data.motionArtwork, undefined);
  const graph = { title: 'test', nodes: [{ ...node, data: { ...node.data, toolParams: { motionScene: motionArtwork.scene } } }], edges: [] };
  for (const mode of ['copy', 'view'] as const) assert.doesNotMatch(JSON.stringify(publicGraph(graph, mode)), /private|motionArtwork|motionScene/);
});

test('job, flow, save and recovery reconcile artwork with the output', () => {
  const local = { ...node, data: { ...node.data, motionArtwork: undefined } };
  const job = { id: 'j', nodeId: 'n', outputUrl: 'image.png', updatedAt: new Date(), motionArtwork };
  assert.deepEqual(restoreBusyNodesFromCompletedJobs([local], [job]).nodes[0].data.motionArtwork, motionArtwork);
  assert.deepEqual(applyCompletedJobOutputs([{ ...local, data: {} }], [job])[0].data.motionArtwork, motionArtwork);
  assert.deepEqual(adoptServerPreview(local, node).data.motionArtwork, motionArtwork);
  assert.deepEqual(mergeFlowPollNodeData(local.data, node.data).motionArtwork, motionArtwork);
  const done = { ...job, status: 'completed' as const, lastJobId: 'j' };
  assert.deepEqual(applyRememberedJobOutput(local.data, done).motionArtwork, motionArtwork);
  assert.equal(applyRememberedJobOutput(node.data, { ...done, outputUrl: 'new.png', motionArtwork: undefined }).motionArtwork, undefined);
});
