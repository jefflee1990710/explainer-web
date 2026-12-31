import { createHash } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { uxEventsCollection } from '@/dao/ux-events';
import { CANVAS_TOPUP_PACK_IDS, PAYMENT_STEPS, SURVEY_REASONS } from '@/model/canvas-payment';
import { roundUsd4, subUsd } from '@/service/billing/usd';

const usd = z.number().finite().nonnegative().max(1_000_000).optional();
const paymentStep = z.object({
  event: z.enum(PAYMENT_STEPS),
  input: z.object({ attemptId: z.string().uuid(), requiredUsd: usd, availableUsd: usd, packId: z.enum(CANVAS_TOPUP_PACK_IDS).optional() }),
});

export function quoteAmounts(requiredUsd?: number, availableUsd?: number) {
  return {
    ...(requiredUsd != null && { requiredUsd: roundUsd4(requiredUsd) }),
    ...(availableUsd != null && { availableUsd: roundUsd4(availableUsd) }),
    ...(requiredUsd != null && availableUsd != null && { shortfallUsd: Math.max(0, subUsd(requiredUsd, availableUsd)) }),
  };
}

// As with Canvas milestones, the document key arbitrates concurrent tabs without a read-before-write race.
async function insertOnce(events: Awaited<ReturnType<typeof uxEventsCollection>>, clerkUserId: string,
  event: string, params: { attemptId: string } & Record<string, unknown>) {
  const key = JSON.stringify([event, clerkUserId, event.startsWith('canvas_survey_') ? null : params.attemptId]);
  const _id = new ObjectId(createHash('sha256').update(key).digest('hex').slice(0, 24));
  const result = await events.updateOne({ _id }, { $setOnInsert: {
    event, clerkUserId, source: 'server', category: 'billing', path: '/app/canvas', params, createdAt: new Date(),
  } }, { upsert: true });
  return result.upsertedCount === 1;
}

export async function recordPaymentStep(uid: string, event: unknown, input: unknown, collection = uxEventsCollection) {
  const parsed = paymentStep.safeParse({ event, input });
  if (!parsed.success) return false;
  const { requiredUsd, availableUsd, ...context } = parsed.data.input;
  const events = await collection();
  const added = await insertOnce(events, uid, parsed.data.event, { ...context, ...quoteAmounts(requiredUsd, availableUsd) });
  if (!added || event !== 'canvas_topup_dismissed') return false;
  const { attemptId } = context;
  if (await events.findOne({ clerkUserId: uid, source: 'server', event: 'canvas_checkout_paid', 'params.attemptId': attemptId })) return false;
  return insertOnce(events, uid, 'canvas_survey_offered', { attemptId });
}

export async function answerSurvey(uid: string, attemptId: string, reason: unknown, collection = uxEventsCollection) {
  const choice = z.enum(SURVEY_REASONS).safeParse(reason);
  if (!choice.success || !z.string().uuid().safeParse(attemptId).success) return false;
  const events = await collection();
  const offer = await events.findOne({ clerkUserId: uid, source: 'server', event: 'canvas_survey_offered', 'params.attemptId': attemptId });
  return !!offer && insertOnce(events, uid, 'canvas_survey_answered', { attemptId, reason: choice.data });
}
