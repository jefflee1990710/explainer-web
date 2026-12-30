import { z } from "zod";
import type { PlanId } from "@/model/subscription";

export type PackId =
  | "pack5"
  | "pack10"
  | "pack20"
  | "pack50"
  | "pack100"
  | "pack500"
  | "pack1000";

export type CreditPackPrice = {
  priceId: string;
  productId: string;
  amountUsd: number;
  // Canonical USD credit last written to Stripe; a change rotates the price and product name.
  creditUsd?: number;
  // Legacy integer credits last written to Stripe.
  credits?: number;
};

// Singleton billing config persisted after Stripe products are created.
export type BillingSettings = {
  _id: "billing";
  starterPriceId: string;
  proPriceId: string;
  studioPriceId: string;
  scalePriceId: string;
  starterProductId: string;
  proProductId: string;
  studioProductId: string;
  scaleProductId: string;
  // Amount last written to Stripe, so we rotate prices when list prices change.
  amountsUsd: Record<PlanId, number>;
  // Previous price ids still map to a plan for existing subscribers.
  legacyPriceIds: Partial<Record<PlanId, string[]>>;
  creditPacks: Record<PackId, CreditPackPrice>;
  updatedAt: Date;
};

export const creditPackPriceSchema = z.object({
  priceId: z.string(),
  productId: z.string(),
  amountUsd: z.number(),
  creditUsd: z.number().optional(),
  credits: z.number().optional(),
});

export const billingSettingsSchema: z.ZodType<BillingSettings> = z.object({
  _id: z.literal("billing"),
  starterPriceId: z.string(),
  proPriceId: z.string(),
  studioPriceId: z.string(),
  scalePriceId: z.string(),
  starterProductId: z.string(),
  proProductId: z.string(),
  studioProductId: z.string(),
  scaleProductId: z.string(),
  amountsUsd: z.object({
    starter: z.number(),
    pro: z.number(),
    studio: z.number(),
    scale: z.number(),
  }),
  legacyPriceIds: z.object({
    starter: z.array(z.string()).optional(),
    pro: z.array(z.string()).optional(),
    studio: z.array(z.string()).optional(),
    scale: z.array(z.string()).optional(),
  }),
  creditPacks: z.object({
    pack5: creditPackPriceSchema,
    pack10: creditPackPriceSchema,
    pack20: creditPackPriceSchema,
    pack50: creditPackPriceSchema,
    pack100: creditPackPriceSchema,
    pack500: creditPackPriceSchema,
    pack1000: creditPackPriceSchema,
  }),
  updatedAt: z.date(),
});
