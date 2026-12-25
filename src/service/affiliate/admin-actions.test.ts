import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { affiliatePlanInputSchema } from '@/model/affiliate-plan';
import { affiliateAdminReadSchema, affiliateUserInputSchema, affiliatePayoutResolutionSchema } from './admin';

function actions(authorized: boolean) {
  let authCalls = 0;
  let writes = 0;
  const dependencies: Record<string, unknown> = {
    'next/cache': { revalidatePath: () => {} },
    '@/service/academy/admin': { resolveScroAdmin: async () => { authCalls++; return authorized ? { ok: true, user: { clerkUserId: 'admin' } } : { ok: false, error: 'forbidden' }; } },
    '@/model/affiliate-plan': { affiliatePlanInputSchema },
    '@/service/affiliate/admin': {
      affiliateAdminReadSchema, affiliateUserInputSchema, affiliatePayoutResolutionSchema,
      getAffiliateAdminData: async () => ({ users: [], plans: [] }),
      saveAffiliateUser: async () => { writes++; }, saveAffiliatePlan: async () => { writes++; },
    },
    '@/service/affiliate/payouts': { settleAffiliatePayout: async () => { writes++; } },
  };
  const compiled = ts.transpileModule(readFileSync(new URL('../../presentation/actions/affiliate-admin.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const api = {} as typeof import('@/presentation/actions/affiliate-admin');
  runInNewContext(compiled, { exports: api, require: (id: string) => dependencies[id] });
  return { api, authCalls: () => authCalls, writes: () => writes };
}

test('all admin actions resolve auth; denied reads throw and mutations return errors without writes', async () => {
  const { api, authCalls, writes } = actions(false);
  await assert.rejects(api.getAffiliateAdminDataAction({}), /forbidden/);
  const user = await api.saveAffiliateUserAction({ userId: 'bad', enabled: true, planId: 'basic' });
  const plan = await api.saveAffiliatePlanAction({ name: 'Test', ratesBps: [1001, 0, 0] });
  const payout = await api.resolveAffiliatePayoutAction({ id: 'bad', outcome: 'paid', reference: '', reason: '' });
  for (const result of [user, plan, payout]) { assert.equal(result.ok, false); if (!result.ok) assert.equal(result.error, 'forbidden'); }
  assert.equal(authCalls(), 4);
  assert.equal(writes(), 0);
});

test('authorized actions validate IDs, tier limits and required payment evidence before writes', async () => {
  const { api, writes } = actions(true);
  const id = '012345678901234567890123';
  assert.equal((await api.saveAffiliateUserAction({ userId: 'bad', enabled: true, planId: 'basic' })).ok, false);
  assert.equal((await api.saveAffiliatePlanAction({ name: 'Too high', ratesBps: [0, 201, 0] })).ok, false);
  assert.equal((await api.resolveAffiliatePayoutAction({ id, outcome: 'paid', reference: '  ', reason: '' })).ok, false);
  assert.equal((await api.resolveAffiliatePayoutAction({ id, outcome: 'rejected', reference: '', reason: '  ' })).ok, false);
  assert.equal(writes(), 0);
  assert.equal((await api.saveAffiliateUserAction({ userId: id, enabled: true, planId: 'basic' })).ok, true);
  assert.equal((await api.saveAffiliatePlanAction({ name: 'Custom', ratesBps: [400, 75, 25] })).ok, true);
  assert.equal((await api.resolveAffiliatePayoutAction({ id, outcome: 'paid', reference: 'bank-1', reason: '' })).ok, true);
  assert.equal(writes(), 3);
});
