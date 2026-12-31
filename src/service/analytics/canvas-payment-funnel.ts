import { uxEventsCollection } from '@/dao/ux-events';
import { PAYMENT_STEPS, SURVEY_REASONS } from '@/model/canvas-payment';

const stages = [
  ...PAYMENT_STEPS, 'canvas_checkout_paid', 'canvas_checkout_expired',
  'canvas_survey_offered', 'canvas_survey_answered',
] as const;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Totals = Record<string, number | null>;
function counts<K extends string>(keys: readonly K[], totals: Totals) {
  return Object.fromEntries(keys.map(key => [key, totals[key] ?? 0])) as Record<K, number>;
}

// Empty cohorts still display every stage; missing amounts are not zero-dollar observations.
export function paymentSummary(totals: Totals = {}) {
  const stageCounts = counts(stages, totals);
  return {
    stages: stageCounts,
    unresolved: stageCounts.canvas_topup_viewed - stageCounts.canvas_checkout_paid,
    beforeCheckout: totals.beforeCheckout ?? 0,
    afterClick: totals.afterClick ?? 0,
    afterOpen: totals.afterOpen ?? 0,
    averageShortfall: totals.averageShortfall ?? null,
    reasons: counts(SURVEY_REASONS, totals),
    noAnswer: totals.noAnswer ?? 0,
  };
}

export async function canvasPaymentFunnel(now = new Date(), collection?: Awaited<ReturnType<typeof uxEventsCollection>>) {
  const events = collection ?? await uxEventsCollection();
  const window = {
    createdAt: { $gte: new Date(now.getTime() - 30 * 86400000), $lte: now },
    clerkUserId: { $type: 'string' as const, $regex: /\S/ },
  };
  const seen = (name: typeof stages[number]) => ({ $in: [name, '$events'] });
  const count = (condition: object) => ({ $sum: { $cond: [condition, 1, 0] } });
  const unpaid = { $not: [seen('canvas_checkout_paid')] };
  const [rows, workflowBlocked, runBlocked] = await Promise.all([
    events.aggregate<Totals>([
      { $match: { ...window, source: 'server', event: { $in: stages }, 'params.attemptId': uuid } },
      { $project: {
        clerkUserId: 1, event: 1, createdAt: 1, params: 1,
        viewed: { $eq: ['$event', 'canvas_topup_viewed'] },
        answered: { $and: [
          { $eq: ['$event', 'canvas_survey_answered'] }, { $in: ['$params.reason', SURVEY_REASONS] },
        ] },
      } },
      // One earliest view and latest valid answer per attempt, independent of event retries.
      { $group: {
        _id: { user: '$clerkUserId', attempt: { $toLower: '$params.attemptId' } },
        events: { $addToSet: '$event' },
        shortfall: { $top: { sortBy: { viewed: -1, createdAt: 1, _id: 1 }, output: '$params.shortfallUsd' } },
        reason: { $top: { sortBy: { answered: -1, createdAt: -1, _id: -1 }, output: { $cond: ['$answered', '$params.reason', null] } } },
      } },
      { $match: { events: 'canvas_topup_viewed' } },
      { $group: {
        _id: null,
        ...Object.fromEntries(stages.map(name => [name, count(seen(name))])),
        // Furthest observed stage is exclusive even when a click event was lost.
        beforeCheckout: count({ $and: [unpaid, { $not: [seen('canvas_checkout_clicked')] }, { $not: [seen('canvas_checkout_opened')] }] }),
        afterClick: count({ $and: [unpaid, seen('canvas_checkout_clicked'), { $not: [seen('canvas_checkout_opened')] }] }),
        afterOpen: count({ $and: [unpaid, seen('canvas_checkout_opened')] }),
        averageShortfall: { $avg: { $cond: [{ $gte: ['$shortfall', 0] }, '$shortfall', null] } },
        ...Object.fromEntries(SURVEY_REASONS.map(reason => [reason, count({ $and: [unpaid, { $eq: ['$reason', reason] }] })])),
        noAnswer: count({ $and: [unpaid, seen('canvas_survey_offered'), { $eq: ['$reason', null] }] }),
      } },
    ], { allowDiskUse: true }).toArray(),
    // Context only: workflow blocks originate on the server, single runs in the browser.
    events.countDocuments({ ...window, event: 'workflow_insufficient_credit', source: 'server' }),
    events.countDocuments({ ...window, event: 'run_blocked_insufficient_credits', source: 'client' }),
  ]);
  return { ...paymentSummary(rows[0]), workflowBlocked, runBlocked };
}
