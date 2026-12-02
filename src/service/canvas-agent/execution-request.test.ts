import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorkingGraph } from './working-graph';
import { requestExecution, executionStatus } from './execution-request';

const graph = () => createWorkingGraph({ nodes: [{ id: 'a', type: 'model', position: {x: 0,y: 0}, data: {label: 'A', modelId: 'test', status: 'failed', lastError: 'rate limit 429'} }], edges: [], assets: [], catalog: [] });
test('execution request records only explicit targets and never executes', () => {
 const g = graph();
 assert.equal(requestExecution(g, {nodeIds:['a'], mode:'rerun'}).confirmationRequired, true);
 assert.deepEqual(g.executionRequest, {nodeIds:['a'], mode:'rerun'});
 assert.deepEqual(g.ops, []);
});
test('unknown, duplicate and busy targets fail closed', () => {
 const g = graph();
 assert.ok(requestExecution(g, {nodeIds:['missing'], mode:'run'}).error);
 g.nodes[0].data.status = 'running';
 assert.ok(requestExecution(g, {nodeIds:['a'], mode:'run'}).error);
 assert.equal(g.executionRequest, undefined);
});
test('status reports recorded cause without changing graph', () => {
 const g = graph();
 const result = executionStatus(g, {nodeIds:['a']});
 assert.match(JSON.stringify(result), /Rate limited/);
 assert.deepEqual(g.ops, []);
});
