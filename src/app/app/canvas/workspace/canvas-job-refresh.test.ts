import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGraphRefresh, dueCanvasJobs } from './canvas-job-refresh';

const viewport = { x: 0, y: 0, zoom: 1 };
const node = (id: string, x: number): import('./canvas-graph-state').FlowNode => ({ id, type: 'model', position: { x, y: 100 }, data: { label: id, status: 'running' as const, lastJobId: id } });

test('polls unique visible jobs and slows offscreen and hidden work without starvation', () => {
  const nodes = [node('a', 100), node('a', 100), node('b', 3000), { ...node('c', 0), type: 'media' as const }];
  const last = new Map<string, number>();
  const due = (now: number, hidden = false) => dueCanvasJobs(nodes, viewport, 1000, 800, hidden, last, now);
  assert.deepEqual(due(0), ['a', 'b']);
  last.set('a', 0); last.set('b', 0);
  assert.deepEqual(due(3000), ['a']);
  viewport.x = -2900;
  assert.deepEqual(due(3000), ['b']);
  assert.deepEqual(due(12000), ['a', 'b']);
  assert.deepEqual(due(12000, true), []);
  assert.deepEqual(due(30000, true), ['a', 'b']);
});

test('bursts, visibility catch-up and teardown share a bounded refresh timer', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  let visible = true;
  const calls: number[] = [];
  const refresh = createGraphRefresh(() => calls.push(Date.now()), () => visible);
  for (let i = 0; i < 100; i++) refresh.request();
  t.mock.timers.tick(100);
  assert.equal(calls.length, 1);
  refresh.request(); t.mock.timers.tick(500);
  assert.equal(calls.length, 1);
  visible = false; t.mock.timers.tick(2000); refresh.request();
  assert.equal(calls.length, 1);
  visible = true; refresh.request(); t.mock.timers.tick(100);
  assert.equal(calls.length, 2);
  refresh.request(); refresh.dispose(); t.mock.timers.tick(5000);
  assert.equal(calls.length, 2);
});
