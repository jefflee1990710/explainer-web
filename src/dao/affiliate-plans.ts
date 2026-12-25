import type { OptionalId } from 'mongodb';
import { getDb } from '@/dao/mongo';
import type { AffiliatePlan, AffiliateAdminAudit } from '@/model/affiliate-plan';

// Each version is append-only; assigning a plan ID follows its latest version.
export async function affiliatePlansCollection() {
  return (await getDb()).collection<AffiliatePlan>('affiliate_plans');
}
export async function affiliateAdminAuditCollection() {
  return (await getDb()).collection<OptionalId<AffiliateAdminAudit>>('affiliate_admin_audit');
}
