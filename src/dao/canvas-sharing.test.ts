import test from 'node:test';
import assert from 'node:assert/strict';
import type { CanvasFlowRunState } from '@/model/canvas';
import { editorFlowRevocations } from './canvas-sharing';

const run = (flowRunId: string, runnerUserId: string, nodes: string[]): CanvasFlowRunState => ({
  flowRunId, runnerUserId, status: 'running', waves: [nodes], waveIndex: 0, currentWave: 1, totalWaves: 1,
  activeWaveJobIds: [], failedNodeIds: [], startedAt: new Date(), updatedAt: new Date(),
});

test('removing an editor stops only their flows and keeps other payers’ waiting nodes', () => {
  const removed = 'parallel-12345678-1234-4123-8123-123456789abc';
  const retained = 'parallel-22345678-1234-4123-8123-123456789abc';
  const project = { clerkUserId: 'owner', activeFlowRun: run('primary', 'owner', ['a']), parallelFlowRuns: {
    [removed]: { ...run(removed, 'removed', ['b', 'shared', 'external']), waitForNodeIds: ['external'], requestedNodeIds: ['b'] }, [retained]: run(retained, 'retained', ['shared', 'c']),
  } };
  assert.deepEqual(editorFlowRevocations(project, ['retained']), { paths: [`parallelFlowRuns.${removed}`], waitingIds: ['b'] });
  assert.deepEqual(editorFlowRevocations({ ...project, activeFlowRun: run('primary', 'removed', ['a']) }, ['retained']), {
    paths: ['activeFlowRun', `parallelFlowRuns.${removed}`], waitingIds: ['a', 'b'],
  });
});
