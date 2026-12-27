// Single authoritative ledger for `canvas_jobs` state transitions, idempotent
// USD credit refunds, and synchronized `canvas_projects.nodes.$.data` write-backs.

import { updateCanvasWithHistory, withCanvasHistoryTransaction } from '@/dao/canvas-revisions';
import type { ClientSession } from 'mongodb';

// Injectable storage boundary for transaction tests; production always uses MongoDB.
import { recordCommittedOutput } from '@/service/analytics/canvas-milestones';
export const ledgerStorage = { jobs: canvasJobsCollection, transaction: withCanvasHistoryTransaction, recordCommittedOutput };
const defaultJobWriters = new WeakSet<CanvasJobLedgerDeps['updateCanvasJob']>();
import { scheduleOperatorVideoEmail } from '@/service/notify/operator-email';
import { notifyCanvasJobChanged } from '@/service/canvas/use-cases/notify-graph-saved';
import { ObjectId } from "mongodb";
import { canvasMemberFilter } from "@/service/canvas/sharing/access";
import { canvasJobsCollection, canvasProjectsCollection, usersCollection } from "@/dao";
import type {
  CanvasJob,
  CanvasJobDomainKind,
  CanvasNodeData,
  CanvasOutputKind,
} from "@/model/canvas";
import { resolveUserUsdBalance } from "@/service/billing/credit-balance";
import { refundCanvasSpend } from '@/service/billing/canvas-receipt';
import { recordCommittedRefund, refundCreditUsd, refundWalletUsd } from '@/service/billing/credits';
import { roundUsd4 } from '@/service/billing/usd';
import { getDb } from '@/dao/mongo';
import { withUnlimitedCredits } from "@/service/billing/unlimited-credits";

// Reads a user's authoritative USD credit balance (respecting unlimited accounts).
export async function readUserCreditUsd(clerkUserId: string): Promise<number> {
  const users = await usersCollection();
  const user = await users.findOne({ clerkUserId });
  if (!user) return 0;
  return resolveUserUsdBalance(withUnlimitedCredits(user)).creditUsd;
}

export type RefundCanvasJobResult = {
  refunded: boolean;
  alreadyRefunded: boolean;
  refundedUsd: number;
};

export type UpdateCanvasNodeStateParams = {
  canvasId: ObjectId;
  clerkUserId: string;
  nodeId: string;
  patch: Partial<CanvasNodeData>;
  // Only persisted jobs may bypass membership, and only while still owning this node.
  expectedJobId?: string;
  session?: ClientSession;
  // Completion commits the job after the revision. Defer its notice until both are durable.
  afterCommit?: (notify: () => Promise<void>) => void;
  thumbnailUrl?: string;
  updatedAt: Date;
};

export type CanvasJobLedgerDeps = {
  insertCanvasJob: (job: CanvasJob) => Promise<void>;
  updateCanvasJob: (
    jobId: ObjectId,
    clerkUserId: string,
    update: {
      $set?: Partial<CanvasJob>;
      $unset?: Partial<Record<keyof CanvasJob, "" | 1>>;
    },
  ) => Promise<void>;
  updateCanvasNodeState: (params: UpdateCanvasNodeStateParams) => Promise<void>;
  claimCanvasJobRefund: (
    jobId: ObjectId,
    clerkUserId: string,
    refundedAt: Date,
    session?: ClientSession,
  ) => Promise<CanvasJob | null>;
  refundCreditUsd: (
    clerkUserId: string,
    costUsd: number,
    spendEventKey?: string,
  ) => Promise<void>;
  notifyVideo?: (job: CanvasJob) => void | Promise<void>;
  now: () => Date;
};

// Pure builder for MongoDB positional `nodes.$.data` updates so `staleOutputUrl`
// cleanup and `thumbnailUrl` promotion share one exact rule across all engines.
export function buildNodeStateMongoUpdate(params: {
  patch: Partial<CanvasNodeData>;
  thumbnailUrl?: string;
  updatedAt: Date;
}): {
  $set: Record<string, unknown>;
  $unset?: Record<string, "">;
} {
  const setFields: Record<string, unknown> = { updatedAt: params.updatedAt };
  const unsetFields: Record<string, ""> = {};

  for (const [key, value] of Object.entries(params.patch) as Array<
    [keyof CanvasNodeData, unknown]
  >) {
    const path = `nodes.$.data.${key}`;
    if (value === undefined) {
      unsetFields[path] = "";
    } else {
      setFields[path] = value;
    }
  }

  if (params.thumbnailUrl) {
    setFields.thumbnailUrl = params.thumbnailUrl;
  }

  // A finished rerun becomes the current preview, clearing any stale badge.
  if (
    params.patch.status === "completed" &&
    typeof params.patch.outputUrl === "string" &&
    params.patch.outputUrl.trim()
  ) {
    unsetFields["nodes.$.data.staleOutputUrl"] = "";
  }

  const updateDoc: { $set: Record<string, unknown>; $unset?: Record<string, ""> } = {
    $set: setFields,
  };
  if (Object.keys(unsetFields).length > 0) {
    updateDoc.$unset = unsetFields;
  }
  return updateDoc;
}

export function createDefaultCanvasJobLedgerDeps(): CanvasJobLedgerDeps {
  const deps: CanvasJobLedgerDeps = {
    insertCanvasJob: async (job) => {
      const jobs = await canvasJobsCollection();
      await jobs.insertOne(job);
    },
    updateCanvasJob: async (jobId, clerkUserId, update) => {
      const jobs = await canvasJobsCollection();
      const mongoUpdate: Record<string, unknown> = {};
      if (update.$set && Object.keys(update.$set).length > 0) {
        mongoUpdate.$set = update.$set;
      }
      if (update.$unset && Object.keys(update.$unset).length > 0) {
        mongoUpdate.$unset = update.$unset;
      }
      if (Object.keys(mongoUpdate).length === 0) return;
      await jobs.updateOne({ _id: jobId, clerkUserId, status: { $in: ['queued', 'running'] } }, mongoUpdate);
    },
    updateCanvasNodeState: async ({
      canvasId,
      clerkUserId,
      nodeId,
      patch,
      expectedJobId,
      session,
      afterCommit,
      thumbnailUrl,
      updatedAt,
    }) => {
      const projects = await canvasProjectsCollection();
      const updateDoc = buildNodeStateMongoUpdate({ patch, thumbnailUrl, updatedAt });
      // A persisted job remains authoritative after its payer loses membership.
      if (expectedJobId) {
        if (!ObjectId.isValid(expectedJobId)) return;
        const jobs = await canvasJobsCollection();
        if (!await jobs.findOne({ _id: new ObjectId(expectedJobId), canvasId, nodeId, clerkUserId }, { session })) return;
      }
      const filter = expectedJobId
          ? { _id: canvasId, nodes: { $elemMatch: { id: nodeId, "data.lastJobId": expectedJobId } } }
          : { _id: canvasId, ...canvasMemberFilter(clerkUserId), "nodes.id": nodeId };
      // Stale jobs that lost ownership must not invalidate the whole shared graph.
      const changed = patch.status === 'completed' || 'outputUrl' in patch || 'outputKind' in patch
        ? Boolean(await updateCanvasWithHistory(filter, updateDoc, clerkUserId, 'generation', session))
        : (await projects.updateOne(filter, updateDoc, { session })).modifiedCount > 0;
      if (changed) {
        const publish = async () => {
          if (patch.status === 'completed' || patch.status === 'failed') {
            // Wake only after job and output have committed; polling remains the fallback.
            try {
              const project = await projects.findOne({ _id: canvasId }, { projection: {
                clerkUserId: 1, edges: 1, activeFlowRun: 1, parallelFlowRuns: 1,
              } });
              if (project) {
                const { wakeCanvasFlowsForUpstreamChange } = await import('./flow/wake');
                await wakeCanvasFlowsForUpstreamChange(project, [nodeId]);
              }
            } catch (error) { console.warn('[canvas] flow wake failed', error); }
          }
          await notifyCanvasJobChanged(canvasId.toHexString());
        };
        if (afterCommit) afterCommit(publish);
        else await publish();
      }
    },
    claimCanvasJobRefund: claimRefundInTransaction,
    refundCreditUsd,
    now: () => new Date(),
  };
  defaultJobWriters.add(deps.updateCanvasJob);
  return deps;
}

// The job CAS and node/history write share one transaction: a loser cannot touch the node.
async function transitionJob(
  job: CanvasJob,
  update: Parameters<CanvasJobLedgerDeps['updateCanvasJob']>[2],
  node: UpdateCanvasNodeStateParams,
  deps: CanvasJobLedgerDeps,
): Promise<CanvasJob> {
  // Existing callers inject both persistence writers for local execution harnesses.
  if (!defaultJobWriters.has(deps.updateCanvasJob)) {
    await deps.updateCanvasNodeState(node);
    await deps.updateCanvasJob(job._id, job.clerkUserId, update);
    return { ...job, ...update.$set, ...(update.$unset && 'error' in update.$unset ? { error: undefined } : {}) };
  }
  let notify: (() => Promise<void>) | undefined;
  const result = await ledgerStorage.transaction(async session => {
    notify = undefined; // MongoDB may rerun this callback after a write conflict.
    const jobs = await ledgerStorage.jobs();
    const changed = await jobs.findOneAndUpdate(
      { _id: job._id, clerkUserId: job.clerkUserId, status: { $in: ['queued', 'running'] },
        ...(update.$set?.dispatchPhase === 'uncertain' ? {
          dispatchPhase: { $in: ['dispatching', 'uncertain'] }, externalJobId: { $exists: false }, statusUrl: { $exists: false },
        } : {}),
      },
      update,
      { session, returnDocument: 'after' },
    );
    if (!changed) {
      const current = await jobs.findOne({ _id: job._id, clerkUserId: job.clerkUserId }, { session });
      if (!current) throw new Error('Canvas job no longer exists');
      return { job: current, won: false };
    }
    await deps.updateCanvasNodeState({ ...node, session, afterCommit: callback => { notify = callback; } });
    return { job: changed, won: true };
  });
  // Scro domain jobs send their own notices; FFmpeg edits are not generations.
  const settled = result.job;
  if (result.won && settled.status === 'completed') await ledgerStorage.recordCommittedOutput(settled);
  if (result.won && settled.status === 'completed' && settled.outputKind === 'video' &&
      settled.provider !== 'scro' && settled.provider !== 'ffmpeg') {
    await (deps.notifyVideo ?? scheduleOperatorVideoEmail)(settled);
  }
  await notify?.();
  return settled;
}

function resolveLedgerDeps(overrides?: Partial<CanvasJobLedgerDeps>): CanvasJobLedgerDeps {
  const defaults = createDefaultCanvasJobLedgerDeps();
  return overrides ? { ...defaults, ...overrides } : defaults;
}

// Storage-only intent: legacy failed jobs must never be swept automatically.
type RefundJob = CanvasJob & { refundPendingAt?: Date; refundSkipped?: boolean };
type RefundEvent = Pick<CanvasJob, '_id' | 'clerkUserId' | 'chargedUsd' | 'spendEventKey'> & {
  refundedAt: Date;
  refundedUsd: number;
};

const claimRefundInTransaction: CanvasJobLedgerDeps['claimCanvasJobRefund'] = async (
  jobId, clerkUserId, refundedAt, session,
) => {
  if (!session?.inTransaction()) throw new Error('Refund requires a transaction');
  const jobs = await ledgerStorage.jobs();
  return jobs.findOneAndUpdate(
    { _id: jobId, clerkUserId, status: 'failed', refundedAt: { $exists: false }, refundSkipped: { $ne: true } },
    { $set: { refundedAt, updatedAt: refundedAt }, $unset: { refundPendingAt: '' } },
    { session, returnDocument: 'after' },
  );
};

// The job ID is also the unique event ID. Even an accidentally cleared marker cannot pay twice.
export async function refundCanvasJobOnce(
  jobId: string | ObjectId,
  clerkUserId: string,
  deps?: Partial<CanvasJobLedgerDeps>,
): Promise<RefundCanvasJobResult> {
  const resolved = resolveLedgerDeps(deps);
  const objectId =
    typeof jobId === "string"
      ? ObjectId.isValid(jobId)
        ? new ObjectId(jobId)
        : null
      : jobId;

  if (!objectId) {
    return { refunded: false, alreadyRefunded: false, refundedUsd: 0 };
  }

  const refundedAt = resolved.now();
  const settle = async (session?: ClientSession) => {
    const claimed = await resolved.claimCanvasJobRefund(objectId, clerkUserId, refundedAt, session);
    if (!claimed) {
      const current = session && await (await ledgerStorage.jobs()).findOne(
        { _id: objectId, clerkUserId }, { session, projection: { refundedAt: 1 } },
      );
      return { refunded: false, alreadyRefunded: session ? !!current?.refundedAt : true, refundedUsd: 0 };
    }
    const { chargedUsd, spendEventKey } = claimed;
    if (!Number.isFinite(chargedUsd) || chargedUsd < 0) throw new Error('Invalid Canvas charge');
    let refundedUsd = roundUsd4(chargedUsd);
    if (resolved.refundCreditUsd !== refundCreditUsd) {
      // In-memory executor harnesses supply their own wallet and job store.
      if (refundedUsd > 0) await resolved.refundCreditUsd(clerkUserId, refundedUsd, spendEventKey);
    } else {
      if (!session) throw new Error('Refund wallet requires a transaction');
      const events = (await getDb()).collection<RefundEvent>('canvas_refund_events');
      const prior = await events.findOne({ _id: objectId }, { session });
      if (prior) {
        if (prior.clerkUserId !== clerkUserId || prior.chargedUsd !== chargedUsd || prior.spendEventKey !== spendEventKey) {
          throw new Error('Canvas refund receipt mismatch');
        }
        return { refunded: false, alreadyRefunded: true, refundedUsd: 0 };
      }
      if (refundedUsd > 0) {
        const credited = await refundCanvasSpend(session, clerkUserId, `canvas:${objectId.toHexString()}`, refundedUsd, 'full');
        if (credited !== null) refundedUsd = credited;
        else if (!await refundWalletUsd(clerkUserId, refundedUsd, session)) refundedUsd = 0;
      }
      await (await ledgerStorage.jobs()).updateOne({ _id: objectId, clerkUserId }, { $set: { refundedUsd } }, { session });
      await events.insertOne({ _id: objectId, clerkUserId, chargedUsd, refundedAt, refundedUsd,
        ...(spendEventKey !== undefined ? { spendEventKey } : {}),
      }, { session });
    }
    return { refunded: true, alreadyRefunded: false, refundedUsd, spendEventKey };
  };
  const result = resolved.claimCanvasJobRefund === claimRefundInTransaction
    ? await ledgerStorage.transaction(settle) : await settle();
  if (result.refundedUsd > 0 && resolved.refundCreditUsd === refundCreditUsd) {
    await recordCommittedRefund(clerkUserId, result.refundedUsd, result.spendEventKey);
  }
  return { refunded: result.refunded, alreadyRefunded: result.alreadyRefunded, refundedUsd: result.refundedUsd };
}

// Bounded cron sweep. Move persistent errors behind other jobs so they cannot starve the queue.
export async function reconcilePendingCanvasRefunds(limit = 50) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) throw new Error('Invalid refund sweep limit');
  const jobs = (await getDb()).collection<RefundJob>('canvas_jobs');
  await jobs.createIndex({ refundPendingAt: 1 }, { sparse: true });
  const pending = await jobs.find({ status: 'failed', refundedAt: { $exists: false }, refundPendingAt: { $exists: true } },
    { projection: { clerkUserId: 1, refundPendingAt: 1 } },
  ).sort({ refundPendingAt: 1 }).limit(limit).toArray();
  const stats = { scanned: pending.length, refunded: 0, failed: 0 };
  for (const job of pending) {
    try {
      const result = await refundCanvasJobOnce(job._id, job.clerkUserId);
      if (result.refunded) stats.refunded++;
    } catch (error) {
      stats.failed++;
      console.error('Canvas refund reconciliation failed', job._id, error);
      await jobs.updateOne({ _id: job._id, refundPendingAt: job.refundPendingAt, refundedAt: { $exists: false } },
        { $set: { refundPendingAt: new Date() } });
    }
  }
  return stats;
}

// Inserts a newly queued job and synchronizes the node status to `queued`.
export async function markJobQueued(
  job: CanvasJob,
  deps?: Partial<CanvasJobLedgerDeps>,
): Promise<CanvasJob> {
  const resolved = resolveLedgerDeps(deps);
  await resolved.insertCanvasJob(job);
  await resolved.updateCanvasNodeState({
    canvasId: job.canvasId,
    clerkUserId: job.clerkUserId,
    nodeId: job.nodeId,
    expectedJobId: job._id.toHexString(),
    patch: {
      status: "queued",
      lastJobId: job._id.toHexString(),
      lastCostUsd: job.chargedUsd,
      lastError: undefined,
    },
    updatedAt: job.updatedAt,
  });
  return job;
}

// Transitions a dispatched job to `running` and updates the canvas node state.
export async function markJobRunning(
  job: CanvasJob,
  meta: {
    domainKind?: CanvasJobDomainKind;
    externalJobId?: string;
    statusUrl?: string;
  },
  deps?: Partial<CanvasJobLedgerDeps>,
): Promise<CanvasJob> {
  const resolved = resolveLedgerDeps(deps);
  const updatedAt = resolved.now();
  const jobSet: Partial<CanvasJob> = {
    status: "running",
    dispatchPhase: 'accepted',
    ...(meta.domainKind !== undefined ? { domainKind: meta.domainKind } : {}),
    ...(meta.externalJobId !== undefined ? { externalJobId: meta.externalJobId } : {}),
    ...(meta.statusUrl !== undefined ? { statusUrl: meta.statusUrl } : {}),
    updatedAt,
  };

  return transitionJob(job, { $set: jobSet }, {
    canvasId: job.canvasId,
    clerkUserId: job.clerkUserId,
    nodeId: job.nodeId,
    expectedJobId: job._id.toHexString(),
    patch: {
      status: "running",
      lastJobId: job._id.toHexString(),
      lastCostUsd: job.chargedUsd,
      lastError: undefined,
    },
    updatedAt,
  }, resolved);
}

// Settles a job as `completed`, clears errors/stale flags, and promotes image thumbnails.
export async function markJobCompleted(
  job: CanvasJob,
  completion: {
    outputUrl: string;
    outputKind: CanvasOutputKind;
    externalJobId?: string;
    statusUrl?: string;
    motionArtwork?: CanvasJob['motionArtwork'];
    extraNodePatch?: Partial<CanvasNodeData>;
    includeCostInPatch?: boolean;
  },
  deps?: Partial<CanvasJobLedgerDeps>,
): Promise<CanvasJob> {
  const resolved = resolveLedgerDeps(deps);
  const completedAt = resolved.now();
  // Carry only the internal job ID and original seconds into the canvas.
  const seconds = job.inputSnapshot?.durationSeconds;
  if (job.provider === 'higgsfield' && job.inputSnapshot?.resolution === '480p' && typeof seconds === 'number') {
    completion = { ...completion, extraNodePatch: { ...completion.extraNodePatch,
      klingDraft: { jobId: job._id.toHexString(), seconds } } };
  }
  const jobSet: Partial<CanvasJob> = {
    status: "completed",
    dispatchPhase: 'accepted',
    ...(completion.externalJobId !== undefined
      ? { externalJobId: completion.externalJobId }
      : {}),
    ...(completion.statusUrl !== undefined ? { statusUrl: completion.statusUrl } : {}),
    outputUrl: completion.outputUrl,
    outputKind: completion.outputKind,
    ...(completion.motionArtwork ? { motionArtwork: completion.motionArtwork } : {}),
    outputNodePatch: {
      ...(completion.motionArtwork ? { motionArtwork: completion.motionArtwork } : {}),
      outputUrl: completion.outputUrl,
      outputKind: completion.outputKind,
      ...(completion.extraNodePatch ?? {}),
    },
    updatedAt: completedAt,
  };

  // Keep the job retryable until the canvas and its revision have committed.
  const includeCost = completion.includeCostInPatch ?? true;
  let notify: (() => Promise<void>) | undefined;
  const completed = await transitionJob(job, { $set: jobSet, $unset: { error: '' } }, {
    afterCommit: callback => { notify = callback; },
    canvasId: job.canvasId,
    clerkUserId: job.clerkUserId,
    nodeId: job.nodeId,
    expectedJobId: job._id.toHexString(),
    patch: {
      status: "completed",
      lastJobId: job._id.toHexString(),
      outputUrl: completion.outputUrl,
      outputKind: completion.outputKind,
      ...(includeCost ? { lastCostUsd: job.chargedUsd } : {}),
      lastError: undefined,
      motionArtwork: completion.motionArtwork,
      ...(completion.extraNodePatch ?? {}),
    },
    ...(completion.outputKind === "image" ? { thumbnailUrl: completion.outputUrl } : {}),
    updatedAt: completedAt,
  }, resolved);
  await notify?.();
  return completed;
}

// Settles a job as `failed`, triggers idempotent refund unless skipped, and writes node error.
export async function markJobFailed(
  job: CanvasJob,
  errorMessage: string,
  deps?: Partial<CanvasJobLedgerDeps>,
  options?: {
    skipRefund?: boolean;
    includeCostInPatch?: boolean;
  },
): Promise<CanvasJob> {
  const resolved = resolveLedgerDeps(deps);
  const failedAt = resolved.now();
  const includeCost = options?.includeCostInPatch ?? true;
  // Commit the refund intent with the failure, before notifications or any wallet work.
  const failure: Partial<RefundJob> = {
    status: 'failed', error: errorMessage, updatedAt: failedAt,
    dispatchPhase: errorMessage === 'SUBMISSION_UNKNOWN' ? 'uncertain' : job.externalJobId ? 'accepted' : undefined,
    ...(options?.skipRefund ? { refundSkipped: true } : { refundPendingAt: failedAt }),
  };
  const failed = await transitionJob(job, {
    $set: failure,
  }, {
    canvasId: job.canvasId,
    clerkUserId: job.clerkUserId,
    nodeId: job.nodeId,
    expectedJobId: job._id.toHexString(),
    patch: {
      status: "failed",
      lastJobId: job._id.toHexString(),
      lastError: errorMessage,
      ...(includeCost ? { lastCostUsd: job.chargedUsd } : {}),
    },
    updatedAt: failedAt,
  }, resolved);
  if (failed.status !== 'failed') return failed;
  if (options?.skipRefund || failed.refundedAt) return failed;
  const refund = await refundCanvasJobOnce(job._id, job.clerkUserId, resolved);
  if (!refund.refunded && !refund.alreadyRefunded) return failed;
  // Return the durable timestamp (another caller may have won the refund race).
  if (resolved.claimCanvasJobRefund === claimRefundInTransaction) {
    return await (await ledgerStorage.jobs()).findOne({ _id: job._id, clerkUserId: job.clerkUserId }) ?? failed;
  }
  return refund.refunded ? { ...failed, refundedAt: failedAt } : failed;
}
