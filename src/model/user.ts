import type { ObjectId } from "mongodb";
import { z } from "zod";
import { objectIdSchema } from "@/model/primitives";
import { hotTopicItemSchema, type HotTopicItem } from "@/model/hot-topic";

// App user mirrored from Firebase Auth into MongoDB.
// clerkUserId holds the Firebase uid so older documents and queries stay valid.
export type AppUser = {
  _id: ObjectId;
  clerkUserId: string;
  email: string;
  name: string;
  stripeCustomerId?: string;
  // Canonical USD credit balance ($0.0001 precision).
  creditUsd?: number;
  // Unspent one-time pack USD credit that survives monthly refill.
  bonusCreditUsd?: number;
  // Current period bar denominator in USD (monthly allowance + packs).
  creditLimitUsd?: number;
  // Absent on legacy accounts. Only a new Mongo insert opts into the verified welcome pack.
  welcomeCreditPending?: boolean;
  welcomeCreditGrantedAt?: Date;
  // Seven-day $1 free-trial wallet, kept separate from paid and legacy balances.
  trialCreditUsd?: number;
  trialExpiresAt?: Date;
  // Timestamp set once the account is migrated from legacy integer credits.
  creditMigratedAt?: Date;
  // Legacy integer credit fields kept optional for lazy read fallback and migration.
  credits?: number;
  bonusCredits?: number;
  // Historical records only; new checkout never reads this field.
  signupDiscountPercent?: number;
  // First-touch acquisition captured at registration for source attribution.
  acquisition?: { source: string; medium?: string; campaign?: string; referrerHost?: string; capturedAt: Date };
  creditLimit?: number;
  processedCheckoutIds?: string[];
  // Invoice retries must not count as permanent top-up eligibility.
  processedInvoiceIds?: string[];
  // Operator switch. Only true accounts see and use Affiliate.
  affiliateEnabled?: boolean;
  affiliatePlanId?: string;
  // Affiliate: direct referrer and upline chain [L1, L2, L3].
  referredByUserId?: ObjectId;
  uplineUserIds?: ObjectId[];
  // Versions of Terms and Privacy the user last accepted. Missing or stale blocks the app.
  legalAcceptance?: {
    termsVersion: string;
    privacyVersion: string;
    acceptedAt: Date;
  };
  // Top-level flag for querying users who opted in to receive marketing emails.
  marketingEmailsAllowed?: boolean;
  canvasReminderClaimedAt?: Date;
  // Timestamped audit record of the user's marketing email consent preference.
  marketingConsent?: {
    consented: boolean;
    updatedAt: Date;
  };
  // Account ban / enforcement block flag. Blocked users cannot sign in or register.
  isBlocked?: boolean;
  blockedReason?: string;
  blockedAt?: Date;
  // Times this user ran “fill voice from blueprint”, used for the 5-minute cap.
  voiceFillAt?: Date[];
  // 4-hour cached personalized Hot Topics generated from the user's recent creations.
  hotTopicsCache?: {
    generatedAt: Date;
    topics: HotTopicItem[];
  };
  createdAt: Date;
  updatedAt: Date;
};

export const appUserSchema: z.ZodType<AppUser> = z.object({
  _id: objectIdSchema,
  clerkUserId: z.string(),
  email: z.string(),
  name: z.string(),
  stripeCustomerId: z.string().optional(),
  creditUsd: z.number().optional(),
  bonusCreditUsd: z.number().optional(),
  creditLimitUsd: z.number().optional(),
  welcomeCreditPending: z.boolean().optional(),
  welcomeCreditGrantedAt: z.date().optional(),
  creditMigratedAt: z.date().optional(),
  credits: z.number().optional(),
  bonusCredits: z.number().optional(),
  signupDiscountPercent: z.number().optional(),
  acquisition: z.object({ source: z.string(), medium: z.string().optional(), campaign: z.string().optional(), referrerHost: z.string().optional(), capturedAt: z.date() }).optional(),
  creditLimit: z.number().optional(),
  processedCheckoutIds: z.array(z.string()).optional(),
  processedInvoiceIds: z.array(z.string()).optional(),
  affiliateEnabled: z.boolean().optional(),
  affiliatePlanId: z.string().optional(),
  referredByUserId: objectIdSchema.optional(),
  uplineUserIds: z.array(objectIdSchema).optional(),
  legalAcceptance: z
    .object({
      termsVersion: z.string(),
      privacyVersion: z.string(),
      acceptedAt: z.date(),
    })
    .optional(),
  marketingEmailsAllowed: z.boolean().optional(),
  canvasReminderClaimedAt: z.date().optional(),
  marketingConsent: z
    .object({
      consented: z.boolean(),
      updatedAt: z.date(),
    })
    .optional(),
  isBlocked: z.boolean().optional(),
  blockedReason: z.string().optional(),
  blockedAt: z.date().optional(),
  voiceFillAt: z.array(z.date()).optional(),
  hotTopicsCache: z
    .object({
      generatedAt: z.date(),
      topics: z.array(hotTopicItemSchema),
    })
    .optional(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
