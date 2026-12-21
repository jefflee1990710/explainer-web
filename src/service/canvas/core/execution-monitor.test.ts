import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanvasNode, CanvasNodeData } from '@/model/canvas';
import type { CanvasFlowRunDto } from '@/model/canvas-dto';
import { executionWaits } from './execution-monitor';

const node = (id: string, data: CanvasNodeData): CanvasNode => ({ id, type: 'model', data, position: { x: 0, y: 0 } });
const wire = (source: string, target = 'cut') => ({ id: source + target, source, target, sourceHandle: 'output', targetHandle: 'videos' });
const run: CanvasFlowRunDto = { flowRunId: 'flow', status: 'running', nodeIds: ['cut'], pendingNodeIds: ['cut'], canResolveWait: true, currentWave: 1, totalWaves: 2, failedNodeIds: [] };
const cut = node('cut', { status: 'queued' });
const old = node('old', { status: 'completed', outputUrl: 'clip', staleOutputUrl: 'clip' });

test('outdated clips require version-specific consent once other inputs are ready', () => {
  const wait = executionWaits([cut, old], [wire('old')], [run]).get('cut');
  assert.deepEqual(wait?.blockers, [{ id: 'old', reason: 'outdated' }]);
  assert.deepEqual(wait?.outdatedInputs, [{ id: 'old', outputUrl: 'clip' }]);
  const approved = { ...run, outdatedApprovals: [{ nodeId: 'cut', inputs: [{ id: 'old', outputUrl: 'clip' }] }] };
  assert.equal(executionWaits([cut, old], [wire('old')], [approved]).size, 0);
  assert.deepEqual(executionWaits([cut, node('old', { outputUrl: 'other', staleOutputUrl: 'other' })], [wire('old')], [approved]).get('cut')?.outdatedInputs, [{ id: 'old', outputUrl: 'other' }]);
  const mixed = executionWaits([cut, old, node('busy', { status: 'running' })], [wire('old'), wire('busy')], [run]);
  assert.equal(mixed.get('cut')?.outdatedInputs, undefined);
  assert.deepEqual(mixed.get('cut')?.blockers, []);
  assert.equal(executionWaits([node('cut', { status: 'queued', lastJobId: 'job' }), old], [wire('old')], [run]).size, 0);
});

test('scheduled work in another flow or a real job is normal waiting, not an alert', () => {
  for (const status of ['running', 'queued'] as const) {
    assert.deepEqual(executionWaits([cut, node('x', { status, lastJobId: 'job' })], [wire('x')], [run]).get('cut')?.blockers, []);
  }
  const retry = { ...run, flowRunId: 'retry', nodeIds: ['old'], pendingNodeIds: ['old'] };
  assert.deepEqual(executionWaits([cut, old], [wire('old')], [run, retry]).get('cut')?.blockers, []);
  assert.equal(executionWaits([cut, node('old', { outputUrl: 'fresh' })], [wire('old')], [run]).size, 0);
});

test('reports root blockers across queued dependencies and deduplicates shared inputs', () => {
  const nodes = [cut, node('mid', { status: 'queued' }), node('failed', { status: 'failed' }), node('missing', {})];
  const edges = [wire('mid'), wire('failed', 'mid'), wire('missing', 'mid'), wire('missing')];
  const waits = executionWaits(nodes, edges, [{ ...run, pendingNodeIds: ['mid', 'cut'] }]);
  assert.deepEqual(waits.get('cut')?.blockers, [{ id: 'failed', reason: 'failed' }, { id: 'missing', reason: 'missing' }]);
  assert.equal(waits.get('mid')?.canResolve, true);
  assert.equal(executionWaits(nodes, [...edges, wire('cut', 'mid')], [{...run, pendingNodeIds: ['mid','cut']}]).get('cut')?.blockers.some(b => b.reason === 'cycle'), true);
});
