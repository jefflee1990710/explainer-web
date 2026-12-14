import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createJobNotifier } from './notify-graph-saved';

test('coalesces writes per canvas and flushes later changes independently', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls: string[] = [];
  const notify = createJobNotifier(async id => { calls.push(id); });
  const batch = [notify('a'), notify('a'), notify('b')];
  t.mock.timers.tick(100);
  await Promise.all(batch);
  assert.deepEqual(calls, ['a', 'b']);
  const next = notify('a');
  t.mock.timers.tick(100);
  await next;
  assert.deepEqual(calls, ['a', 'b', 'a']);
});
