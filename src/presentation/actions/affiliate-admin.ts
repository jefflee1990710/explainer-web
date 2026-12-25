'use server';

import { revalidatePath } from 'next/cache';
import { resolveScroAdmin } from '@/service/academy/admin';
import { affiliatePlanInputSchema } from '@/model/affiliate-plan';
import { affiliateAdminReadSchema, affiliateUserInputSchema, affiliatePayoutResolutionSchema, getAffiliateAdminData, saveAffiliateUser, saveAffiliatePlan } from '@/service/affiliate/admin';
import { settleAffiliatePayout } from '@/service/affiliate/payouts';

export async function getAffiliateAdminDataAction(input: { query?: string; userId?: string } = {}) {
  const auth = await resolveScroAdmin();
  if (!auth.ok) throw new Error(auth.error);
  return getAffiliateAdminData(affiliateAdminReadSchema.parse(input));
}

export async function saveAffiliateUserAction(input: { userId: string; enabled: boolean; planId: string }) {
  return mutate(async actor => saveAffiliateUser(affiliateUserInputSchema.parse(input), actor));
}

export async function saveAffiliatePlanAction(input: { id?: string; name: string; ratesBps: [number, number, number] }) {
  return mutate(async actor => saveAffiliatePlan(affiliatePlanInputSchema.parse(input), actor));
}

export async function resolveAffiliatePayoutAction(input: { id: string; outcome: 'paid' | 'rejected'; reference: string; reason: string }) {
  return mutate(async actor => settleAffiliatePayout(affiliatePayoutResolutionSchema.parse(input), actor));
}

// Every invocation resolves admin identity before validating input or touching affiliate data.
async function mutate(run: (actor: string) => Promise<void>): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const auth = await resolveScroAdmin();
    if (!auth.ok) return { ok: false, error: auth.error };
    await run(auth.user.clerkUserId);
    revalidatePath('/scroadmin/affiliates');
    revalidatePath('/app/affiliate');
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : '操作失敗' };
  }
}
