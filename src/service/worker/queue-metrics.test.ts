import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import type { WorkerTask } from '@/model/worker-task';
import { addActive, addTerminal, emptyLane, queueWarnings, taskTiming } from './queue-metrics';
import { refundLabel, summarizeTask, taskFilter } from './dashboard-metrics';

const now = new Date('2026-12-21T06:00:00Z');
const ago = (minutes: number) => new Date(+now - minutes * 60000);
const task: WorkerTask = { _id: new ObjectId(), lane: 'gpu', kind: 'canvas_node', status: 'pending',
  targetId: new ObjectId().toHexString(), attempts: 0, maxAttempts: 3, createdAt: ago(120), updatedAt: ago(10), nextAttemptAt: ago(10) };

test('closed GPU email skips only waiting alerts while dashboard and CPU retain them', () => {
  const gpu = { ...emptyLane('gpu'), ready: 1, oldestWait: 600000 };
  assert.deepEqual(queueWarnings(gpu, now, { gpuClosed: true }), []);
  assert.equal(queueWarnings(gpu, now).length, 2);
  assert.equal(queueWarnings(gpu, now, { gpuClosed: false }).length, 2);
  const faults = { ...emptyLane('gpu'), expired: 1, stalled: 1, streak: 3 };
  assert.deepEqual(queueWarnings({ ...faults, ready: 1, oldestWait: 600000 }, now, { gpuClosed: true }), queueWarnings(faults, now));
  assert.equal(queueWarnings({ ...gpu, lane: 'cpu' }, now, { gpuClosed: true }).length, 1);
});

test('parked jobs, upstream waits and backoff never inflate backlog or GPU alarms', () => {
  const gpu = emptyLane('gpu');
  addActive(gpu, { ...task, stage: 'parked' }, now);
  addActive(gpu, { ...task, stage: 'awaiting_first-start' }, now);
  addActive(gpu, { ...task, nextAttemptAt: new Date('2100-01-01') }, now);
  addActive(gpu, { ...task, nextAttemptAt: ago(-1), attempts: 1 }, now);
  assert.deepEqual(gpu, { ...emptyLane('gpu'), parked: 3, delayed: 1, retrying: 1 });
  assert.deepEqual(queueWarnings(gpu, now), []);
  addActive(gpu, task, now);
  assert.equal(gpu.oldestWait, 600000);
  assert.equal(queueWarnings(gpu, now).length, 2);
  addTerminal(gpu, { status: 'completed', completedAt: ago(1) });
  assert.equal(queueWarnings(gpu, now).length, 1);
});

test('recent heartbeat, expired lease and stalled worker are distinct even on last attempt', () => {
  const cpu = emptyLane('cpu');
  const active = { ...task, status: 'in_progress' as const, attempts: 3, startedAt: ago(9), lockedUntil: ago(-10) };
  addActive(cpu, { ...active, heartbeatAt: ago(1) }, now);
  assert.deepEqual(queueWarnings(cpu, now), []);
  addActive(cpu, { ...active, heartbeatAt: ago(3) }, now);
  addActive(cpu, { ...active, lockedUntil: ago(1), heartbeatAt: ago(1) }, now);
  assert.equal(cpu.expired, 1);
  assert.equal(cpu.stalled, 1);
  assert.equal(queueWarnings(cpu, now).length, 2);
  assert.equal(taskTiming(active, now).wait, 60000);
  assert.equal(taskTiming(active, now).retries, 2);
});

test('consecutive terminal failures stop at first success, separately per lane', () => {
  const cpu = emptyLane('cpu');
  for (const status of ['failed', 'failed', 'completed', 'failed'] as const) addTerminal(cpu, { status });
  assert.equal(cpu.failed, 3);
  assert.equal(cpu.streak, 2);
  assert.deepEqual(queueWarnings(cpu, now), []);
  const gpu = emptyLane('gpu');
  for (let i = 0; i < 3; i++) addTerminal(gpu, { status: 'failed' });
  assert.equal(queueWarnings(gpu, now).length, 1);
});

test('only matching receipts verify refunds and zero-dollar settlement is explicit', () => {
  const job = { _id: new ObjectId(), status: 'failed' as const, chargedUsd: 0.1 };
  assert.equal(refundLabel({ ...job, refundedAt: now }), '退款標記（未核實）');
  assert.equal(refundLabel({ ...job, refundPendingAt: now }), '待退款');
  assert.equal(refundLabel({ ...job, refundSkipped: true }), '略過退款');
  assert.equal(refundLabel(job, { _id: job._id, refundedUsd: 0 }), '已結算（$0）');
  assert.equal(refundLabel(job, { _id: job._id, refundedUsd: 0.1 }), '已退款（已核實）');
  assert.equal(refundLabel(job, { _id: new ObjectId(), refundedUsd: 0.1 }), '待核對');
  assert.equal(refundLabel(job, { _id: job._id, refundedUsd: 0.2 }), '金額待核對');
});

test('task summaries omit sensitive fields and reject unknown filters', () => {
  const summary = summarizeTask({ ...task, payload: { prompt: 'PRIVATE' }, error: 'timeout https://PRIVATE',
    workerId: 'PRIVATE', outputUrl: 'PRIVATE', stage: 'PRIVATE' }, now);
  assert.equal(summary.error, '執行逾時');
  assert.doesNotMatch(JSON.stringify(summary), /PRIVATE|targetId|workerId|payload|outputUrl/);
  assert.equal(taskFilter(['pending']), 'all');
  assert.equal(taskFilter('failed'), 'failed');
});
