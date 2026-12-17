import assert from 'node:assert/strict';
import test from 'node:test';
import { groupRunState, reservedFlowNodes } from './group-run-state';

test('only scheduled nodes lock, failed dependencies remain retryable', () => {
  const locked = reservedFlowNodes([{ ...run, failedNodeIds: ['a'] }, { ...run, flowRunId: 'parallel-d', nodeIds: ['d'] }]);
  assert.deepEqual([...locked], ['b', 'd']);
  assert.equal(locked.has('c'), false);
});

const run = { flowRunId: 'a', status: 'running' as const, currentWave: 1, totalWaves: 2, failedNodeIds: [], nodeIds: ['a', 'b'] };
const busy = new Set(['d']);

test('independent groups remain available while busy and overlapping groups are blocked', () => {
  assert.equal(groupRunState(['c'], [run], busy).blocked, false);
  assert.equal(groupRunState(['d'], [run], busy).blocked, true);
  assert.deepEqual(groupRunState(['a'], [run], busy), { blocked: true, run: undefined });
  assert.equal(groupRunState(['c'], [{...run, nodeIds: undefined}], busy).blocked, true);
});

test('only stop one contained flow, including after reload', () => {
  const runs = [run, {...run, flowRunId: 'parallel-c', nodeIds: ['c']}];
  assert.equal(groupRunState(['c'], runs, busy).run?.flowRunId, 'parallel-c');
  assert.equal(groupRunState(['a', 'b', 'c'], runs, busy).run, undefined);
});
