// Polls a running canvas job and settles it when the provider finishes or the wait expires.
// Callers keep importing pollCanvasJobs from "@/service/canvas/execution/executor".
// Provider-specific status reads live in execution/providers/.

import { ObjectId } from "mongodb";
import { canvasJobsCollection } from "@/dao";
import type { CanvasJob } from "@/model/canvas";
import { findCanvasModel } from "@/service/canvas/catalog/model-catalog";
import { refundCanvasJobOnce } from "@/service/canvas/execution/job-ledger";
import {
  resolveDeps,
  type CanvasExecutorDeps,
  type PollCanvasJobsInput,
  type PollCanvasJobsResult,
} from "@/service/canvas/execution/jobs/deps";
import { settleFailedJob } from "@/service/canvas/execution/jobs/settle";
import { pollAdapterFor } from "@/service/canvas/execution/providers";

// Maximum wall-clock wait for an async Canvas job before failing & refunding.
export const CANVAS_ASYNC_JOB_TIMEOUT_MS = 30 * 60 * 1000;
export const CANVAS_IMAGE_JOB_TIMEOUT_MS = 15 * 60 * 1000;
export const CANVAS_SEGMENTATION_JOB_TIMEOUT_MS = 60 * 60 * 1000;

export function isCanvasJobTimedOut(
  job: Pick<CanvasJob, "status" | "outputKind" | "provider" | "createdAt"> & Partial<Pick<CanvasJob, "modelId">>,
  nowMs: number,
): boolean {
  if (job.status !== "queued" && job.status !== "running") return false;
  const createdMs = job.createdAt instanceof Date ? job.createdAt.getTime() : Number.NaN;
  if (!Number.isFinite(createdMs)) return false;
  // Accept the SAM Video identifier used outside the canonical catalog too.
  const modelId = job.modelId === "mentalok:sam31-vid" ? "mentalok:sam-3-1-video" : job.modelId;
  const isSegmentation = modelId ? findCanvasModel(modelId)?.category === "segmentation" : false;
  const limit = isSegmentation
    ? CANVAS_SEGMENTATION_JOB_TIMEOUT_MS
    : job.outputKind === "video" || job.provider === "scro" || job.provider === "ffmpeg"
      ? CANVAS_ASYNC_JOB_TIMEOUT_MS
      : CANVAS_IMAGE_JOB_TIMEOUT_MS;
  return nowMs - createdMs >= limit;
}

async function pollSingleCanvasJob(
  job: CanvasJob,
  resolved: CanvasExecutorDeps,
): Promise<CanvasJob> {
  if (job.status === "completed") {
    return job;
  }
  if (job.status === "failed") {
    // Ensure a failed job is refunded at most once even if a prior failure crashed mid-settlement.
    if (!job.refundedAt) {
      await refundCanvasJobOnce(job._id, job.clerkUserId, resolved);
    }
    return job;
  }

  // A lost submit response is not permission to submit again. Re-read the receipt
  // before expiry; a concurrent acceptance also fences the failure transaction.
  if ((job.dispatchPhase === 'dispatching' || job.dispatchPhase === 'uncertain') &&
      !job.externalJobId && !job.statusUrl) {
    if (!isCanvasJobTimedOut(job, resolved.now().getTime())) return job;
    const latest = await resolved.findCanvasJobById?.(job._id);
    if (!latest) return job;
    if (latest.status !== 'running') return latest;
    if (!latest.externalJobId && !latest.statusUrl) {
      return settleFailedJob(latest, 'SUBMISSION_UNKNOWN', resolved);
    }
    job = latest;
  }

  // Sequence runs as canvas_node, so there is no provider externalJobId to poll.
  if (job.modelId === 'ffmpeg:sequence' && job.status === 'queued' && resolved.findSequenceTask) {
    const task = await resolved.findSequenceTask(job._id);
    const now = resolved.now().getTime();
    if (task?.status === 'in_progress' && task.lockedUntil && task.lockedUntil.getTime() > now) return job;
    if (!task || task.status === 'pending') {
      if (now - job.createdAt.getTime() < 120_000) return job;
      return settleFailedJob(job, 'Sequence 渲染 Worker 未接單，請確認服務已啟動後重試。', resolved);
    }
    // The worker publishes its result before closing the task. Never fail a completed render.
    if (task.status === 'completed') return await resolved.findCanvasJobById?.(job._id) ?? job;
    return settleFailedJob(job, 'Sequence 渲染 Worker 執行中斷，請重新執行。', resolved);
  }

  // A paused poller may return after the provider finished; check once before expiry.
  let receivedOutput = false;
  const polled = await pollAdapterFor(job.provider).poll(job, {
    ...resolved,
    ...(resolved.depth && { depth: { ...resolved.depth, persist: async (...args) => {
      receivedOutput = true;
      return resolved.depth!.persist(...args);
    } } }),
    persistMedia: async (...args) => {
      // Blob transfer failures must remain retryable even after the provider deadline.
      receivedOutput = true;
      return resolved.persistMedia(...args);
    },
  });
  if (!receivedOutput && isCanvasJobTimedOut(polled, resolved.now().getTime())) {
    return settleFailedJob(polled, "模型執行逾時，USD Credit 已自動退還", resolved);
  }

  return polled;
}

export async function pollSingleCanvasJobById(
  jobId: ObjectId,
  deps?: Partial<CanvasExecutorDeps>,
): Promise<CanvasJob | null> {
  const resolved = resolveDeps(deps);
  const job = resolved.findCanvasJobById
    ? await resolved.findCanvasJobById(jobId)
    : await (await canvasJobsCollection()).findOne({ _id: jobId });
  if (!job) return null;
  return pollSingleCanvasJob(job, resolved);
}

// Polls active Mentalok, OpenRouter, Scro, and FFmpeg jobs for a canvas project in parallel,
// copying completed outputs into permanent Vercel Blob storage and issuing
// idempotent single refunds on provider failures.
export async function pollCanvasJobs(
  input: PollCanvasJobsInput,
  deps?: Partial<CanvasExecutorDeps>,
): Promise<PollCanvasJobsResult> {
  const resolved = resolveDeps(deps);
  if (!ObjectId.isValid(input.canvasId)) {
    const creditUsd = await resolved.getUserCreditUsd(input.clerkUserId);
    return { jobs: [], creditUsd };
  }

  const uniqueJobIds: ObjectId[] = [];
  const seen = new Set<string>();
  for (const rawId of input.jobIds) {
    const trimmed = rawId.trim();
    if (!trimmed || seen.has(trimmed) || !ObjectId.isValid(trimmed)) continue;
    seen.add(trimmed);
    uniqueJobIds.push(new ObjectId(trimmed));
  }

  if (uniqueJobIds.length === 0) {
    const creditUsd = await resolved.getUserCreditUsd(input.clerkUserId);
    return { jobs: [], creditUsd };
  }

  const canvasObjectId = new ObjectId(input.canvasId);
  if (!await resolved.findCanvasProject(canvasObjectId, input.clerkUserId)) {
    return { jobs: [], creditUsd: await resolved.getUserCreditUsd(input.clerkUserId) };
  }
  const existingJobs = await resolved.findCanvasJobsByIds(
    canvasObjectId,
    input.clerkUserId,
    uniqueJobIds,
  );

  const updatedJobs = await Promise.all(
    existingJobs.map((job) => pollSingleCanvasJob(job, resolved)),
  );

  const creditUsd = await resolved.getUserCreditUsd(input.clerkUserId);
  return { jobs: updatedJobs, creditUsd };
}
