// Single authoritative ledger for `canvas_jobs` state transitions, idempotent
// USD credit refunds, and synchronized `canvas_projects.nodes.$.data` write-backs.

import { updateCanvasWithHistory, withCanvasHistoryTransaction } from '@/dao/canvas-revisions';
import type { ClientSession } from 'mongodb';

// Injectable storage boundary for transaction tests; production always uses MongoDB.
export const ledgerStorage = { jobs: canvasJobsCollection, transaction: withCanvasHistoryTransaction };
const defaultJobWriters = new WeakSet<CanvasJobLedgerDeps['updateCanvasJob']>();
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
import { refundCreditUsd } from "@/service/billing/credits";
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
  ) => Promise<CanvasJob | null>;
  refundCreditUsd: (
    clerkUserId: string,
    costUsd: number,
    spendEventKey?: string,
  ) => Promise<void>;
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
      await jobs.updateOne({ _id: jobId, clerkUserId }, mongoUpdate);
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
        if (afterCommit) afterCommit(() => notifyCanvasJobChanged(canvasId.toHexString()));
        else await notifyCanvasJobChanged(canvasId.toHexString());
      }
    },
    claimCanvasJobRefund: async (jobId, clerkUserId, refundedAt) => {
      const jobs = await ledgerStorage.jobs();
      return jobs.findOneAndUpdate(
        {
          _id: jobId,
          clerkUserId,
          status: 'failed',
          refundedAt: { $exists: false },
        },
        {
          $set: { refundedAt, updatedAt: refundedAt },
        },
        { returnDocument: "after" },
      );
    },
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
      { _id: job._id, clerkUserId: job.clerkUserId, status: { $in: ['queued', 'running'] } },
      update,
      { session, returnDocument: 'after' },
    );
    if (!changed) {
      const current = await jobs.findOne({ _id: job._id, clerkUserId: job.clerkUserId }, { session });
      if (!current) throw new Error('Canvas job no longer exists');
      return current;
    }
    await deps.updateCanvasNodeState({ ...node, session, afterCommit: callback => { notify = callback; } });
    return changed;
  });
  await notify?.();
  return result;
}

function resolveLedgerDeps(overrides?: Partial<CanvasJobLedgerDeps>): CanvasJobLedgerDeps {
  const defaults = createDefaultCanvasJobLedgerDeps();
  return overrides ? { ...defaults, ...overrides } : defaults;
}

// Atomically claims `refundedAt` on `canvas_jobs` (`refundedAt: { $exists: false }`)
// before refunding USD credit so concurrent polls or retries never double-refund.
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

  const claimed = await resolved.claimCanvasJobRefund(
    objectId,
    clerkUserId,
    resolved.now(),
  );
  if (!claimed) {
    return { refunded: false, alreadyRefunded: true, refundedUsd: 0 };
  }

  if (claimed.chargedUsd > 0) {
    await resolved.refundCreditUsd(
      clerkUserId,
      claimed.chargedUsd,
      claimed.spendEventKey,
    );
  }

  return {
    refunded: true,
    alreadyRefunded: false,
    refundedUsd: claimed.chargedUsd,
  };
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
    ...(completion.externalJobId !== undefined
      ? { externalJobId: completion.externalJobId }
      : {}),
    ...(completion.statusUrl !== undefined ? { statusUrl: completion.statusUrl } : {}),
    outputUrl: completion.outputUrl,
    outputKind: completion.outputKind,
    outputNodePatch: {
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
  const failed = await transitionJob(job, {
    $set: { status: 'failed', error: errorMessage, updatedAt: failedAt },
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
  const refund = options?.skipRefund
    ? { refunded: false }
    : await refundCanvasJobOnce(job._id, job.clerkUserId, resolved);
  return { ...failed, ...(refund.refunded ? { refundedAt: failedAt } : {}) };
}
