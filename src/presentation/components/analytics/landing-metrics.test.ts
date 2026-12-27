import assert from 'node:assert/strict';
import test from 'node:test';
import { landingMetrics } from './landing-metrics';

function visit() {
  const events: [string, Record<string, number>?][] = [];
  const metrics = landingMetrics((name, params) => events.push([name, params]));
  return { events, metrics };
}

test('hidden time is excluded and delayed timers catch up exactly once', () => {
  const { metrics, events } = visit();
  metrics.update(0, false);
  metrics.exit(100);
  assert.equal(events.length, 0);
  metrics.once('landing_visible');
  assert.equal(metrics.update(1000, true), 3000);
  metrics.update(3500, false);
  assert.equal(metrics.update(60000, true), 500);
  assert.equal(metrics.update(60500, true), 7000);
  metrics.once('landing_visible');
  metrics.exit(87500);
  metrics.exit(88000);
  assert.deepEqual(events.map(([name]) => name), ['landing_visible', 'landing_active_3s', 'landing_active_10s', 'landing_active_30s', 'landing_exit']);
  assert.equal(events.at(-1)?.[1]?.durationMs, 30000);
});

test('scroll reports crossed thresholds once and retains the highest visible depth', () => {
  const { metrics, events } = visit();
  metrics.once('landing_visible');
  metrics.update(0, true);
  metrics.scroll(10, 0);
  metrics.scroll(76, 100);
  metrics.scroll(5, 100);
  metrics.update(500, false);
  metrics.scroll(100, 100);
  assert.deepEqual(events.slice(1).map(([, params]) => params?.percent), [25, 50, 75]);
  metrics.update(5000, true);
  metrics.scroll(99.5, 100);
  metrics.scroll(50, 100);
  metrics.exit(5500);
  assert.deepEqual(events.slice(4), [['scroll_depth', { percent: 100 }], ['landing_exit', { durationMs: 1000, maxScrollPercent: 100 }]]);
});
