import test from 'node:test';
import assert from 'node:assert/strict';
import { createMetrics, canvasMetrics } from './local-metrics';

test('only the first milestones count and snapshot contains only aggregate values', () => {
  let time = 100;
  const metrics = createMetrics(() => time);
  time = 110;
  metrics.event('preview');
  time = 140;
  metrics.event('preview');
  metrics.event('export');
  metrics.event('connected');
  metrics.event('rejected');
  metrics.bytes(128);
  metrics.bytes(32);
  for (let i = 1; i <= 20; i++) metrics.frame(i);
  assert.deepEqual(metrics.snapshot(), { previewMs: 10, exportMs: 40, connected: 1, rejected: 1, transferBytes: 160, frameP95: 19, samples: 20 });
});

test('opt-in is ephemeral and late callbacks cannot contaminate a new session', () => {
  canvasMetrics.event('export');
  assert.equal(canvasMetrics.current(), undefined);
  const old = canvasMetrics.start();
  old.event('connected');
  canvasMetrics.stop();
  assert.equal(canvasMetrics.current(), undefined);
  const fresh = canvasMetrics.start();
  old.frame(500);
  assert.equal(fresh.snapshot().samples, 0);
  assert.equal(fresh.snapshot().connected, 0);
  for (let i = 0; i < 500; i++) fresh.frame(5);
  assert.equal(fresh.snapshot().samples, 200);
  canvasMetrics.stop();
});
