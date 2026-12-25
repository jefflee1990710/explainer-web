import { z } from 'zod';

// Public UI limits; per-tier ceilings also bound commissions across mixed plans.
export const AFFILIATE_PLAN_MAX_RATES_BPS = [1000, 200, 100] as const;
export const AFFILIATE_PLAN_MAX_TOTAL_BPS = 1300;
export type AffiliateRatesBps = [number, number, number];
export const affiliateRatesBpsSchema = z.tuple([
  z.number().int().min(0).max(AFFILIATE_PLAN_MAX_RATES_BPS[0]),
  z.number().int().min(0).max(AFFILIATE_PLAN_MAX_RATES_BPS[1]),
  z.number().int().min(0).max(AFFILIATE_PLAN_MAX_RATES_BPS[2]),
]);
export const affiliatePlanInputSchema = z.object({
  id: z.string().trim().min(1).max(100).optional(),
  name: z.string().trim().min(1).max(80),
  ratesBps: affiliateRatesBpsSchema,
}).strict();
export type AffiliatePlan = {
  _id: string;
  planId: string;
  name: string;
  version: number;
  ratesBps: AffiliateRatesBps;
  createdAt: Date;
  createdBy: string;
};
export const BASIC_AFFILIATE_PLAN = {
  id: 'basic', name: 'Basic', version: 1, ratesBps: [400, 75, 25] as AffiliateRatesBps,
};
export type AffiliateAdminAudit = {
  _id: import('mongodb').ObjectId;
  actorClerkUserId: string;
  action: 'user' | 'plan' | 'payout';
  targetId: string;
  before: unknown;
  after: unknown;
  createdAt: Date;
};
