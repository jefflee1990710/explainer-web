import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import type { AffiliateLedgerEntry, CreditLot } from '@/model/affiliate';
import { executeConsumeCommissionReversal } from './engine';
import { cashCentsPerUsd, planFifoSpendUsd } from './lots';

function fixture(creditUsd = 0.36, baseAmountCents = 36, commissions = [1, 0, 0]) {
  const originals = commissions.flatMap((amountCents, i): AffiliateLedgerEntry[] => amountCents > 0 ? [{
    _id: new ObjectId(), affiliateClerkUserId: `affiliate-${i}`, sourceClerkUserId: 'payer',
    tier: (i + 1) as 1 | 2 | 3, kind: 'consume', amountCents, rate: [0.03, 0.01, 0.005][i]!,
    baseAmountCents, creditUsd, cashCentsPerUsd: cashCentsPerUsd(baseAmountCents, creditUsd),
    eventKey: `spend:consume:L${i + 1}`, createdAt: new Date(),
  }] : []);
  const reversals: AffiliateLedgerEntry[] = [];
  const lots: CreditLot[] = [];
  const credits: number[] = [];
  const reverse = (refundedUsd: number, partialRefundEventKey?: string) => executeConsumeCommissionReversal({
    originals, refundedUsd, spenderClerkUserId: 'payer', originalEventKey: 'spend', partialRefundEventKey,
  }, {
    findReversals: async original => reversals.filter(entry => entry.reversesEventKey === original.eventKey),
    writeLedger: async entry => {
      if (reversals.some(existing => existing.eventKey === entry.eventKey)) return false;
      reversals.push({ ...entry, _id: new ObjectId(), createdAt: new Date() });
      return true;
    },
    creditAffiliate: async (_id, cents) => { credits.push(cents); },
    restoreLot: async lot => {
      if (!lots.some(existing => existing.sourceId === lot.sourceId)) lots.push({ ...lot, _id: new ObjectId() });
    },
  });
  return { originals, reversals, lots, credits, reverse };
}

test('audio delta reverses only its proportion, then final failure reverses the remainder once', async () => {
  const f = fixture();
  await f.reverse(0.24, 'audio:settlement');
  assert.equal(f.reversals[0]?.amountCents, 0);
  assert.equal(f.reversals[0]?.baseAmountCents, 24);
  assert.equal(f.lots[0]?.amountPaidCents, 24);
  assert.equal(f.lots[0]?.creditUsdOriginal, 0.24);
  await f.reverse(0.24, 'audio:settlement');
  assert.equal(f.lots.length, 1);
  assert.equal(f.reversals.length, 1);
  await f.reverse(0.12);
  await f.reverse(0.12);
  await f.reverse(0.24, 'audio:settlement');
  assert.deepEqual(f.credits, [0, -1]);
  assert.equal(f.reversals.length, 2);
  assert.equal(f.reversals[1]?.eventKey, 'spend:consume:L1:reverse');
  assert.equal(f.reversals[1]?.creditUsd, 0.12);
  assert.equal(f.lots.length, 2);
  assert.equal(f.lots.reduce((sum, lot) => sum + lot.amountPaidCents, 0), 36);
});

test('cumulative rounding conserves every tier commission and proportional FIFO cash base', async () => {
  const f = fixture(1, 101, [3, 1, 1]);
  await f.reverse(0.3333, 'audio:first');
  await f.reverse(0.3333, 'audio:second');
  assert.deepEqual(f.lots.map(lot => lot.amountPaidCents), [34, 33]);
  await f.reverse(0.3334);
  assert.deepEqual(f.lots.map(lot => lot.amountPaidCents), [34, 33, 34]);
  for (const original of f.originals) {
    const entries = f.reversals.filter(entry => entry.reversesEventKey === original.eventKey);
    assert.equal(entries.reduce((sum, entry) => sum + entry.amountCents, 0), -original.amountCents);
    assert.equal(entries.reduce((sum, entry) => sum + entry.baseAmountCents, 0), 101);
  }
  const replay = planFifoSpendUsd(f.lots, 1);
  assert.equal(replay.totalAmountCents, 101);
  assert.equal(replay.slices.length, 3);
});

test('existing full refunds keep the original key, exact commission and full FIFO base', async () => {
  const f = fixture(69.5, 6015, [180, 60, 30]);
  await f.reverse(69.5);
  await f.reverse(69.5);
  assert.deepEqual(f.credits, [-180, -60, -30]);
  assert.deepEqual(f.reversals.map(entry => entry.eventKey), f.originals.map(entry => `${entry.eventKey}:reverse`));
  assert.equal(f.lots.length, 1);
  assert.equal(f.lots[0]?.sourceId, 'refund:spend');
  assert.equal(f.lots[0]?.amountPaidCents, 6015);
  assert.equal(f.lots[0]?.cashCentsPerUsd, 6015 / 69.5);
});

test('full reversal before delayed partial reversal cannot restore or reverse twice', async () => {
  const f = fixture();
  await f.reverse(0.36);
  await f.reverse(0.24, 'audio:settlement');
  assert.equal(f.reversals.length, 1);
  assert.equal(f.lots.length, 1);
  assert.deepEqual(f.credits, [-1]);
});

test('failure remainder arriving before the audio delta still conserves the original charge', async () => {
  const f = fixture();
  await f.reverse(0.12);
  await f.reverse(0.24, 'audio:settlement');
  await f.reverse(0.12);
  assert.equal(f.reversals.reduce((sum, entry) => sum + entry.amountCents, 0), -1);
  assert.equal(f.lots.reduce((sum, lot) => sum + lot.amountPaidCents, 0), 36);
  assert.equal(f.lots.length, 2);
});

test('zero-cost settlement reverses everything and later failure is harmless', async () => {
  const f = fixture();
  await f.reverse(0.36, 'audio:settlement');
  await f.reverse(0);
  assert.deepEqual(f.credits, [-1]);
  assert.equal(f.lots.length, 1);
});
