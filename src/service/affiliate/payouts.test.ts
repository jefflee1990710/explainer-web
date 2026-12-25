import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { ObjectId } from 'mongodb';
import ts from 'typescript';
import { PAYOUT_MIN_CENTS } from './rates';

// A transactional in-memory adapter exercises production orchestration without a live DB.
function setup() {
  type Row = Record<string, unknown>;
  const state: Record<string, Row[]> = {
    wallets: [{ _id: new ObjectId(), clerkUserId: 'user', pendingCents: 6000, paidCents: 0, lifetimeEarnedCents: 6000 }],
    payouts: [], ledger: [], audit: [],
  };
  let failInsert = false;
  function matches(row: Row, filter: Row): boolean {
    return Object.entries(filter).every(([key, value]) => {
      if (value && typeof value === 'object' && '$exists' in value) return (row[key] !== undefined) === value.$exists;
      return value instanceof ObjectId ? value.equals(row[key] as ObjectId) : row[key] === value;
    });
  }
  const collection = (key: string) => ({
    findOne: async (filter: Row) => state[key].find(row => matches(row, filter)) ?? null,
    insertOne: async (row: Row) => {
      if (failInsert && key === 'payouts') throw new Error('injected write failure');
      state[key].push({ _id: new ObjectId(), ...row });
    },
    updateOne: async (filter: Row, update: { $set?: Row; $inc?: Record<string, number>; $unset?: Row }) => {
      const row = state[key].find(row => matches(row, filter));
      if (!row) return { modifiedCount: 0 };
      Object.assign(row, update.$set);
      for (const [field, value] of Object.entries(update.$inc ?? {})) row[field] = Number(row[field] ?? 0) + value;
      for (const field of Object.keys(update.$unset ?? {})) delete row[field];
      return { modifiedCount: 1 };
    },
  });
  let queue = Promise.resolve();
  const session = { withTransaction: (fn: () => Promise<void>) => {
    const next = queue.then(async () => {
      const snapshot = Object.fromEntries(Object.entries(state).map(([key, rows]) => [key, rows.map(row => ({ ...row }))]));
      try { await fn(); } catch (error) { Object.assign(state, snapshot); throw error; }
    });
    queue = next.catch(() => {});
    return next;
  } };
  const dependencies: Record<string, unknown> = {
    mongodb: { ObjectId }, './rates': { PAYOUT_MIN_CENTS },
    '@/dao': { affiliatesCollection: async () => collection('wallets'), affiliateLedgerCollection: async () => collection('ledger'), payoutRequestsCollection: async () => collection('payouts') },
    '@/dao/mongo': { getClientPromise: async () => ({ withSession: (run: (value: typeof session) => unknown) => run(session) }) },
    '@/dao/affiliate-plans': { affiliateAdminAuditCollection: async () => collection('audit') },
  };
  const compiled = ts.transpileModule(readFileSync(new URL('./payouts.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const engine = {} as typeof import('./payouts');
  runInNewContext(compiled, { exports: engine, require: (id: string) => dependencies[id] });
  return { engine, state, failInsert: () => { failInsert = true; } };
}

test('concurrent payout requests reserve once; paid settles once and does not transfer money', async () => {
  const { engine, state } = setup();
  const results = await Promise.allSettled([engine.createAffiliatePayout('user'), engine.createAffiliatePayout('user')]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(state.payouts.length, 1);
  assert.equal(state.wallets[0].pendingCents, 0);
  assert.equal(state.ledger[0].amountCents, -6000);
  const id = String(state.payouts[0]._id);
  await engine.settleAffiliatePayout({ id, outcome: 'paid', reference: 'bank-123', reason: '' }, 'admin');
  assert.equal(state.wallets[0].paidCents, 6000);
  assert.equal(state.wallets[0].pendingCents, 0);
  assert.equal(state.wallets[0].activePayoutId, undefined);
  assert.equal(state.payouts[0].status, 'paid');
  assert.equal(state.payouts[0].paymentReference, 'bank-123');
  assert.equal(state.audit.length, 1);
  await assert.rejects(engine.settleAffiliatePayout({ id, outcome: 'rejected', reference: '', reason: 'late' }, 'admin'));
  assert.equal(state.wallets[0].paidCents, 6000);
  assert.equal(state.audit.length, 1);
});

test('rejected payout returns exactly the hold and allows a new request', async () => {
  const { engine, state } = setup();
  await engine.createAffiliatePayout('user');
  const id = String(state.payouts[0]._id);
  await engine.settleAffiliatePayout({ id, outcome: 'rejected', reference: '', reason: 'invalid bank details' }, 'admin');
  assert.equal(state.wallets[0].pendingCents, 6000);
  assert.equal(state.wallets[0].paidCents, 0);
  assert.equal(state.ledger[1].kind, 'payout_release');
  assert.equal(state.ledger[1].reversesEventKey, state.ledger[0].eventKey);
  await assert.rejects(engine.settleAffiliatePayout({ id, outcome: 'rejected', reference: '', reason: 'repeat' }, 'admin'));
  await engine.createAffiliatePayout('user');
  assert.equal(state.payouts.length, 2);
  assert.equal(state.wallets[0].pendingCents, 0);
});

test('legacy and forged holds are blocked pending reconciliation', async () => {
  const { engine, state } = setup();
  const legacyId = new ObjectId();
  state.payouts.push({ _id: legacyId, clerkUserId: 'user', amountCents: 6000, status: 'pending' });
  await assert.rejects(engine.settleAffiliatePayout({ id: String(legacyId), outcome: 'paid', reference: 'ref', reason: '' }, 'admin'), /reconciliation/);
  assert.equal(state.wallets[0].pendingCents, 6000);
  assert.equal(state.payouts[0].status, 'pending');
  assert.equal(state.audit.length, 0);
  state.payouts.length = 0;
  await engine.createAffiliatePayout('user');
  state.ledger[0].amountCents = -5000;
  await assert.rejects(engine.settleAffiliatePayout({ id: String(state.payouts[0]._id), outcome: 'rejected', reference: '', reason: 'test' }, 'admin'), /reconciliation/);
  assert.equal(state.wallets[0].pendingCents, 0);
});

test('request insertion failure rolls wallet and ledger back atomically', async () => {
  const { engine, state, failInsert } = setup();
  failInsert();
  await assert.rejects(engine.createAffiliatePayout('user'), /injected/);
  assert.equal(state.wallets[0].pendingCents, 6000);
  assert.equal(state.wallets[0].activePayoutId, undefined);
  assert.equal(state.payouts.length, 0);
  assert.equal(state.ledger.length, 0);
});
