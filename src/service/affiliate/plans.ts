import type { ClientSession } from 'mongodb';
import { affiliatePlansCollection } from '@/dao/affiliate-plans';
import { affiliateRatesBpsSchema, BASIC_AFFILIATE_PLAN } from '@/model/affiliate-plan';

// Missing assignments use Basic without migrations; invalid stored rates fail closed.
export async function resolveAffiliatePlan(planId?: string, session?: ClientSession) {
  if (!planId || planId === BASIC_AFFILIATE_PLAN.id) return { ...BASIC_AFFILIATE_PLAN };
  const plan = await (await affiliatePlansCollection()).findOne({ planId }, { session, sort: { version: -1 } });
  if (!plan) throw new Error('Affiliate 方案不存在');
  return { id: plan.planId, name: plan.name, version: plan.version, ratesBps: affiliateRatesBpsSchema.parse(plan.ratesBps) };
}
