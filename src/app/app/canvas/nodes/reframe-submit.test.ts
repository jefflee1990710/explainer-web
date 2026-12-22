import test from 'node:test';
import assert from 'node:assert/strict';
import { submitReframe } from './reframe-submit';

test('only a current, unchanged quote queues a job and refreshes without a dialog', async () => {
  for (const mode of ['ok', 'price', 'stale', 'failed'] as const) {
    const calls: string[] = [];
    let current = true;
    const result = submitReframe({
      expected: 0.0918, current: () => current,
      quote: async () => {
        calls.push('quote');
        current = mode !== 'stale';
        return { quoteId: 'job', costUsd: mode === 'price' ? 0.0919 : 0.0918 };
      },
      confirm: async id => { calls.push(id); if (mode === 'failed') throw Error('unknown'); },
      refresh: () => calls.push('refresh'),
    });
    if (mode === 'failed') await assert.rejects(result);
    else assert.equal(await result, mode);
    assert.deepEqual(calls, mode === 'ok' || mode === 'failed' ? ['quote', 'job', 'refresh'] : ['quote']);
  }
});
