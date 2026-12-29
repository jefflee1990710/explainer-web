import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import type { AppUser } from '@/model/user';
import * as balance from '@/service/billing/credit-balance';
import * as welcome from '@/service/billing/welcome-credits';

const automatic = ts.transpileModule(readFileSync(new URL('../../service/billing/grant-welcome-credit.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
import { trialClaimFilter, trialDay } from '@/service/billing/trial-eligibility';

const compiled = ts.transpileModule(readFileSync(new URL('./free-trial.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
type Row = Record<string, unknown>;

// Keep the actual action and wallet math; isolate all auth, network and database effects.
function fixture(options: { blocked?: boolean; user?: Partial<AppUser>; count?: number; failInsert?: boolean; emailVerified?: boolean; turnstile?: boolean; launchAt?: Date; grants?: Row[] } = {}) {
  const now = new Date();
  let user: Row = { clerkUserId: 'uid', createdAt: now, creditUsd: 0, bonusCreditUsd: 0, creditLimitUsd: 0, ...options.user };
  let grants: Row[] = options.grants ?? [];
  let guard: Row = { _id: 'daily-hk20', hkDay: trialDay(now), count: options.count ?? 0 };
  let ended = 0;
  const matches = (row: Row, filter: Row): boolean => Object.entries(filter).every(([key, value]) => {
    if (key === '$or') return (value as Row[]).some(part => matches(row, part));
    if (value && typeof value === 'object' && '$gt' in value) return Number(row[key]) > Number(value.$gt);
    return row[key] === value;
  });
  const session = {
    withTransaction: async (callback: () => Promise<unknown>) => {
      const snapshot = structuredClone({ user, grants, guard });
      try { return await callback(); } catch (error) {
        ({ user, grants, guard } = snapshot);
        throw error;
      }
    },
    endSession: async () => { ended++; },
  };
  const checkSession = (options: { session: unknown }) => assert.equal(options.session, session);
  const users = {
    findOne: async (filter: Row, options: { session: unknown }) => { checkSession(options); return matches(user, filter) ? structuredClone(user) : null; },
    updateOne: async (filter: Row, update: { $set: Row }, options: { session: unknown }) => {
      checkSession(options);
      if (!matches(user, filter)) return { matchedCount: 0 };
      Object.assign(user, update.$set);
      return { matchedCount: 1 };
    },
  };
  const collections = {
    trial_grants: {
      findOne: async (filter: Row, options: { session: unknown } | { projection: { _id: number } }) => {
        if ('projection' in options) assert.equal(options.projection._id, 1);
        else checkSession(options);
        return grants.find(row => matches(row, filter)) ?? null;
      },
      insertOne: async (row: Row, options: { session: unknown }) => {
        checkSession(options);
        if (fixtureOptions.failInsert) throw new Error('insert failed');
        grants.push(row);
      },
    },
    trial_trial_guards: {
      findOneAndUpdate: async (_filter: Row, update: { $set: Row }, options: { session: unknown }) => { checkSession(options); Object.assign(guard, update.$set); return guard; },
      updateOne: async (_filter: Row, update: { $set: Row }, options: { session: unknown }) => { checkSession(options); Object.assign(guard, update.$set); },
    },
  };
  const fixtureOptions = options;
  const events: Row[] = [];
  const dependencies: Record<string, unknown> = {
    '@/service/analytics/ux-tracker': { persistUxEvent: async (event: Row) => { events.push(structuredClone(event)); } },
    '@/dao/blocked-users': { normalizeEmail: (value: string) => value.trim().toLowerCase(), isEmailOrUidBlocked: async () => ({ blocked: options.blocked }) },
    '@/service/billing/welcome-credits': welcome,
    './welcome-credits': welcome,
    './credit-balance': balance,
    './trial-eligibility': { trialDay },
    'next/headers': { cookies: async () => ({ get: () => ({ value: 'session' }) }), headers: async () => new Map([['x-real-ip', '203.0.113.1']]) },
    '@/dao/mongo': { getDb: async () => ({ collection: (name: keyof typeof collections) => collections[name] }), getClientPromise: async () => ({ startSession: () => session }) },
    '@/dao/users': { usersCollection: async () => users },
    '@/service/firebase/admin': { adminAuth: () => ({ verifySessionCookie: async () => ({ uid: 'uid' }), getUser: async () => ({ uid: 'uid', email: ' New@EXAMPLE.com ', emailVerified: options.emailVerified ?? true }) }) },
    '@/service/firebase/session': { SESSION_COOKIE: 'session' },
    '@/service/billing/trial-turnstile': { verifyTurnstile: async () => options.turnstile ?? true },
    '@/service/billing/trial-eligibility': { trialClaimFilter, trialDay },
    '@/service/billing/credit-balance': balance,
  };
  const exports: { hasTrialGrant?: (user: Row) => Promise<boolean>; grantWelcomeCredit?: (user: Row) => Promise<Row>; claimTrialAction?: (token: string, device: string) => Promise<{ ok: boolean; code?: string; canvasUrl?: string }> } = {};
  for (const script of [compiled, automatic]) runInNewContext(script, {
    exports, Date,
    process: { env: { TRIAL_START_AT: (options.launchAt ?? new Date(+now - 86_400_000)).toISOString(), TRIAL_HASH_SALT: 'test', TURNSTILE_SECRET_KEY: 'test', NEXT_PUBLIC_TURNSTILE_SITE_KEY: 'test' } },
    require: (id: string) => { assert.ok(Object.hasOwn(dependencies, id), `Unexpected dependency: ${id}`); return dependencies[id]; },
  });
  const claim = () => exports.claimTrialAction!('token', 'device_1234567890');
  const stale = structuredClone(user);
  const grant = () => exports.grantWelcomeCredit!(stale);
  return { received: () => exports.hasTrialGrant!(user), claim, grant, events, user: () => user, grants: () => grants, guard: () => guard, ended: () => ended };
}

test('server milestones belong to the committed transition, not stale retries or failed grants', async () => {
  const user = { welcomeCreditPending: true };
  const verified = { event: 'email_verified', category: 'auth', source: 'server', clerkUserId: 'uid' };
  const granted = { event: 'trial_credit_granted', category: 'billing', source: 'server', clerkUserId: 'uid' };
  const automatic = fixture({ user });
  assert.equal(await automatic.received(), false);
  await automatic.grant();
  assert.equal(await automatic.received(), true);
  await automatic.grant();
  assert.deepEqual(automatic.events, [verified, { ...granted, params: { grantType: 'welcome' } }]);
  const duplicate = fixture({ user, grants: [{ clerkUserId: 'uid' }] });
  await duplicate.grant();
  assert.deepEqual(duplicate.events, [verified]);
  const legacy = fixture();
  assert.equal(await legacy.received(), false);
  await legacy.claim();
  assert.equal(await legacy.received(), true);
  await legacy.claim();
  assert.deepEqual(legacy.events, [{ ...granted, params: { grantType: 'manual' } }]);
  const unverified = fixture({ user, emailVerified: false });
  await unverified.grant();
  assert.deepEqual(unverified.events, []);
  const failed = fixture({ user, failInsert: true });
  await assert.rejects(failed.grant(), /insert failed/);
  assert.deepEqual(failed.events, []);
});

test('verified pending account receives one permanent pack even after daily quota; stale retry is safe', async () => {
  const f = fixture({ count: 20, user: { welcomeCreditPending: true, creditUsd: 2, creditLimitUsd: 3, trialCreditUsd: .5 } });
  await f.grant();
  const result = await f.grant();
  assert.equal(result.creditUsd, 3);
  assert.equal(result.creditLimitUsd, 4);
  assert.equal(result.bonusCreditUsd, 1);
  assert.equal(result.trialCreditUsd, .5);
  assert.equal(result.welcomeCreditPending, false);
  assert.ok(result.welcomeCreditGrantedAt instanceof Date);
  assert.equal(f.grants().length, 1);
  assert.equal(f.grants()[0].emailHash, welcome.trialHash('new@example.com', 'test'));
  assert.equal(f.guard().count, 20);
  assert.equal((await f.claim()).code, 'already-claimed');
});

test('legacy, unverified and blocked users do not auto-grant', async () => {
  for (const f of [fixture(), fixture({ emailVerified: false, user: { welcomeCreditPending: true } }), fixture({ user: { isBlocked: true, welcomeCreditPending: true } })]) {
    assert.equal((await f.grant()).creditUsd, 0);
    assert.equal(f.ended(), 0);
  }
  const f = fixture({ blocked: true, user: { welcomeCreditPending: true } });
  await assert.rejects(f.grant(), /unavailable/);
  assert.equal((await f.claim()).code, 'blocked');
});

test('prior manual UID or normalized email ends welcome eligibility without granting', async () => {
  for (const grant of [{ clerkUserId: 'uid' }, { emailHash: welcome.trialHash('new@example.com', 'test') }]) {
    const f = fixture({ user: { welcomeCreditPending: true }, grants: [grant] });
    const result = await f.grant();
    assert.equal(result.creditUsd, 0);
    assert.equal(result.welcomeCreditPending, false);
    assert.equal(result.welcomeCreditGrantedAt, undefined);
    assert.equal(f.grants().length, 1);
    assert.equal((await f.claim()).code, 'already-claimed');
  }
});

test('welcome receipt failure rolls back wallet and preserves pending status', async () => {
  const f = fixture({ user: { welcomeCreditPending: true }, failInsert: true });
  await assert.rejects(f.grant(), /insert failed/);
  assert.equal(f.user().creditUsd, 0);
  assert.equal(f.user().welcomeCreditPending, true);
  assert.equal(f.ended(), 1);
});

test('legacy claim grants ordinary permanent credits without contest entry or a trial expiry', async () => {
  const f = fixture();
  const result = await f.claim();
  assert.equal(result.ok, true);
  assert.equal(result.canvasUrl, '/free-trial#claim');
  assert.equal(f.user().creditUsd, 1);
  assert.equal(f.user().bonusCreditUsd, 1);
  assert.equal(f.user().creditLimitUsd, 1);
  assert.equal(f.user().trialCreditUsd, undefined);
  assert.equal(f.user().trialExpiresAt, undefined);
  assert.ok(f.user().creditMigratedAt instanceof Date);
  const resolved = balance.resolveUserUsdBalance(f.user());
  assert.equal(balance.applyTrialSpend(resolved, .6, undefined, new Date('2100-01-01')).creditUsd, .4);
  assert.equal(balance.applyMonthlyRefillUsd({ monthlyCreditUsd: 0, bonusCreditUsd: resolved.bonusCreditUsd }).creditUsd, 1);
  assert.equal(f.grants().length, 1);
  assert.equal(f.guard().count, 1);
  assert.equal(f.ended(), 1);
});

test('claim adds to existing regular funds and leaves legacy trial wallet untouched', async () => {
  const expiry = new Date('2027-01-01');
  const f = fixture({ user: { creditUsd: 2.5, bonusCreditUsd: .5, creditLimitUsd: 5, trialCreditUsd: .7, trialExpiresAt: expiry } });
  await f.claim();
  assert.equal(f.user().creditUsd, 3.5);
  assert.equal(f.user().bonusCreditUsd, 1.5);
  assert.equal(f.user().creditLimitUsd, 6);
  assert.equal(f.user().trialCreditUsd, .7);
  assert.equal(Number(f.user().trialExpiresAt), +expiry);
});

test('claim lazily normalizes legacy regular credits using pack semantics', async () => {
  const f = fixture({ user: { creditUsd: undefined, bonusCreditUsd: undefined, creditLimitUsd: undefined, credits: 50, bonusCredits: 10, creditLimit: 100 } });
  await f.claim();
  assert.equal(f.user().creditUsd, 3);
  assert.equal(f.user().bonusCreditUsd, 1.4);
  assert.equal(f.user().creditLimitUsd, 5);
});

test('repeat claim cannot increase the ordinary balance or daily quota twice', async () => {
  const f = fixture();
  await f.claim();
  assert.equal((await f.claim()).code, 'already-claimed');
  assert.equal(f.user().creditUsd, 1);
  assert.equal(f.grants().length, 1);
  assert.equal(f.guard().count, 1);
});

for (const [name, options, code] of [
  ['pending new account', { user: { welcomeCreditPending: true } }, 'already-claimed'],
  ['automatic grant', { user: { welcomeCreditPending: false, welcomeCreditGrantedAt: new Date() } }, 'already-claimed'],
  ['daily quota', { count: 20 }, 'daily-limit'],
  ['blocked account', { user: { isBlocked: true } }, 'blocked'],
  ['campaign not started', { launchAt: new Date('2100-01-01') }, 'unavailable'],
  ['unverified email', { emailVerified: false }, 'email-not-verified'],
  ['failed Turnstile', { turnstile: false }, 'turnstile'],
] as const) {
  test(`${name} prevents the ordinary credit grant`, async () => {
    const f = fixture(options);
    assert.equal((await f.claim()).code, code);
    assert.equal(f.user().creditUsd, 0);
    assert.equal(f.grants().length, 0);
  });
}

test('accounts of any age can claim permanent credits after campaign launch', async () => {
  const f = fixture({ user: { createdAt: new Date('2020-01-01') } });
  assert.equal((await f.claim()).ok, true);
  assert.equal(f.user().creditUsd, 1);
  assert.equal(f.user().trialExpiresAt, undefined);
});

for (const [field, value] of [
  ['clerkUserId', 'uid'],
  ['emailHash', 'new@example.com'],
  ['ipHash', '203.0.113.1'],
  ['deviceHash', 'device_1234567890'],
] as const) {
  test(`existing ${field} claim keeps the grant guarded`, async () => {
    const storedValue = field === 'clerkUserId' ? value : createHash('sha256').update(`test:${value}`).digest('hex');
    const f = fixture({ grants: [{ [field]: storedValue, createdAt: new Date() }] });
    assert.equal((await f.claim()).code, 'already-claimed');
    assert.equal(f.user().creditUsd, 0);
    assert.equal(f.grants().length, 1);
    assert.equal(f.guard().count, 0);
  });
}

test('failed claim record rolls back the wallet and closes the transaction session', async () => {
  const f = fixture({ failInsert: true });
  await assert.rejects(f.claim, /insert failed/);
  assert.equal(f.user().creditUsd, 0);
  assert.equal(f.user().bonusCreditUsd, 0);
  assert.equal(f.grants().length, 0);
  assert.equal(f.guard().count, 0);
  assert.equal(f.ended(), 1);
});
