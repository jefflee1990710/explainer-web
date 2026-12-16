import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import type { CanvasJob } from '@/model/canvas';
import type { AppUser } from '@/model/user';
import { addUsd } from '@/service/billing/usd';
import { commitCanvasAudioSettlement, type AudioSettlementTransaction } from './audio-settlement';

function fixture(options: { unlimited?: boolean; legacy?: boolean } = {}) {
  const now = new Date();
  const original: CanvasJob = {
    _id: new ObjectId(), canvasId: new ObjectId(), nodeId: 'audio', clerkUserId: 'payer',
    provider: 'argolink', modelId: 'seed-audio', providerModelId: 'seed-audio',
    status: 'running', chargedUsd: 0.36, spendEventKey: 'original-spend',
    inputSnapshot: {}, createdAt: now, updatedAt: now,
  };
  let durable = {
    job: { ...original } as CanvasJob | null,
    user: {
      _id: new ObjectId(), clerkUserId: 'payer', name: 'Payer',
      email: options.unlimited ? 'jeff.lee.1990710@gmail.com' : 'payer@example.com',
      ...(options.legacy ? { credits: 16, bonusCredits: 5, creditLimit: 25 } :
        { creditUsd: 0.64, bonusCreditUsd: 0.2, creditLimitUsd: 1 }),
      createdAt: now, updatedAt: now,
    } as AppUser | null,
  };
  let refunds = 0;
  let queue: Promise<unknown> = Promise.resolve();
  let fail: 'settle' | 'refund' | 'after-refund' | undefined;
  // Serialize mock transactions and publish drafts only at commit, like Mongo write conflicts/retries.
  const transact = <T>(work: (tx: AudioSettlementTransaction) => Promise<T>): Promise<T> => {
    const pending = queue.then(async () => {
      const draft = { job: durable.job && { ...durable.job }, user: durable.user && { ...durable.user } };
      let refundWrites = 0;
      const result = await work({
        findJob: async () => draft.job,
        findUser: async () => draft.user,
        settle: async (_current, cost, spendEventKey, updatedAt) => {
          if (fail === 'settle') return false;
          draft.job = { ...draft.job!, chargedUsd: cost, spendEventKey, updatedAt };
          return true;
        },
        refund: async (_user, patch) => {
          if (fail === 'refund') return false;
          draft.user = { ...draft.user!, ...patch };
          refundWrites++;
          if (fail === 'after-refund') throw new Error('terminated');
          return true;
        },
      });
      durable = draft;
      refunds += refundWrites;
      return result;
    });
    queue = pending.catch(() => {});
    return pending;
  };
  const cancel = () => transact(async tx => {
    const current = await tx.findJob();
    if (!current || current.refundedAt) return;
    // Mirrors the existing failure refund claim: read the persisted remaining charge.
    current.refundedAt = new Date();
    current.status = 'failed';
    const user = await tx.findUser();
    if (user && !options.unlimited) {
      await tx.refund(user, { creditUsd: addUsd(user.creditUsd ?? 0, current.chargedUsd) });
    }
  });
  return {
    original, transact, cancel,
    state: () => durable,
    refunds: () => refunds,
    setFailure: (value: typeof fail) => { fail = value; },
  };
}

test('refunds reservation delta atomically, preserves bonus and spend key, and is idempotent', async () => {
  const f = fixture();
  const first = await commitCanvasAudioSettlement(f.original, 0.12, f.transact);
  assert.deepEqual(first, { spendEventKey: 'original-spend', refundedUsd: 0.24 });
  assert.equal(f.state().job?.chargedUsd, 0.12);
  assert.equal(f.state().job?.refundedAt, undefined);
  assert.equal(f.state().user?.creditUsd, 0.88);
  assert.equal(f.state().user?.bonusCreditUsd, 0.2);
  assert.equal(f.state().user?.creditLimitUsd, 1);
  assert.deepEqual(await commitCanvasAudioSettlement(f.original, 0.12, f.transact), {
    spendEventKey: 'original-spend', refundedUsd: 0,
  });
  assert.equal(f.refunds(), 1);
});

test('simultaneous settlement attempts refund the difference once', async () => {
  const f = fixture();
  const results = await Promise.all([
    commitCanvasAudioSettlement(f.original, 0.06, f.transact),
    commitCanvasAudioSettlement(f.original, 0.06, f.transact),
  ]);
  assert.equal(results.reduce((sum, result) => addUsd(sum, result.refundedUsd), 0), 0.3);
  assert.equal(f.state().user?.creditUsd, 0.94);
  assert.equal(f.refunds(), 1);
});

for (const cancellationFirst of [true, false]) test(`failure racing settlement (cancellation first=${cancellationFirst}) cannot over-refund`, async () => {
  const f = fixture();
  const settled = cancellationFirst
    ? await Promise.allSettled([f.cancel(), commitCanvasAudioSettlement(f.original, 0.12, f.transact)])
    : await Promise.allSettled([commitCanvasAudioSettlement(f.original, 0.12, f.transact), f.cancel()]);
  assert.equal(settled[cancellationFirst ? 1 : 0].status, cancellationFirst ? 'rejected' : 'fulfilled');
  assert.equal(f.state().user?.creditUsd, 1);
  assert.ok(f.state().job?.refundedAt);
  await assert.rejects(commitCanvasAudioSettlement(f.original, 0.12, f.transact), /退款或取消/);
  assert.equal(f.state().user?.creditUsd, 1);
});

for (const failure of ['settle', 'refund', 'after-refund'] as const) test(`${failure} failure rolls back both job and wallet`, async () => {
  const f = fixture();
  f.setFailure(failure);
  await assert.rejects(commitCanvasAudioSettlement(f.original, 0.12, f.transact));
  assert.equal(f.state().job?.chargedUsd, 0.36);
  assert.equal(f.state().user?.creditUsd, 0.64);
  f.setFailure(undefined);
  await commitCanvasAudioSettlement(f.original, 0.12, f.transact);
  assert.equal(f.state().user?.creditUsd, 0.88);
});

test('unlimited settlement lowers refundable charge without wallet changes or commission reversal', async () => {
  const f = fixture({ unlimited: true });
  const before = { ...f.state().user! };
  const result = await commitCanvasAudioSettlement(f.original, 0.12, f.transact);
  assert.equal(result.refundedUsd, 0);
  assert.equal(f.state().job?.chargedUsd, 0.12);
  assert.deepEqual(f.state().user, before);
  assert.equal(f.refunds(), 0);
});

test('legacy wallet migration preserves resolved bonus and limit', async () => {
  const f = fixture({ legacy: true });
  await commitCanvasAudioSettlement(f.original, 0.12, f.transact);
  assert.equal(f.state().user?.creditUsd, 0.88);
  assert.equal(f.state().user?.bonusCreditUsd, 0.2);
  assert.equal(f.state().user?.creditLimitUsd, 1);
  assert.ok(f.state().user?.creditMigratedAt);
});

test('zero actual cost refunds the entire reservation and keeps later failure harmless', async () => {
  const f = fixture();
  await commitCanvasAudioSettlement(f.original, 0, f.transact);
  assert.equal(f.state().job?.chargedUsd, 0);
  assert.equal(f.state().job?.refundedAt, undefined);
  await f.cancel();
  assert.equal(f.state().user?.creditUsd, 1);
});

test('unchanged charge returns fallback key without touching the wallet', async () => {
  const f = fixture();
  delete f.state().job!.spendEventKey;
  f.state().job!.status = 'queued';
  assert.deepEqual(await commitCanvasAudioSettlement(f.original, 0.36, f.transact), {
    spendEventKey: `canvas:${f.original._id.toHexString()}`, refundedUsd: 0,
  });
  assert.equal(f.refunds(), 0);
});

for (const cost of [-0.01, NaN, Infinity, 0.36001, 0.37]) test(`rejects invalid or over-reservation actual cost ${cost}`, async () => {
  const f = fixture();
  await assert.rejects(commitCanvasAudioSettlement(f.original, cost, f.transact), /預扣金額/);
  assert.equal(f.state().user?.creditUsd, 0.64);
});

test('persisted smaller charge cannot be increased by an old reservation snapshot', async () => {
  const f = fixture();
  await commitCanvasAudioSettlement(f.original, 0.06, f.transact);
  await assert.rejects(commitCanvasAudioSettlement(f.original, 0.12, f.transact), /預扣金額不符/);
  assert.equal(f.state().user?.creditUsd, 0.94);
});

for (const state of ['missing', 'failed', 'completed', 'refunded', 'wrong-payer'] as const) test(`rejects ${state} job even if the charge equals actual cost`, async () => {
  const f = fixture();
  if (state === 'missing') f.state().job = null;
  else if (state === 'refunded') f.state().job!.refundedAt = new Date();
  else if (state === 'wrong-payer') f.state().job!.clerkUserId = 'someone-else';
  else f.state().job!.status = state;
  await assert.rejects(commitCanvasAudioSettlement(f.original, 0.36, f.transact));
  assert.equal(f.state().user?.creditUsd, 0.64);
});
