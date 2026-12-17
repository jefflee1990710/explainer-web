import type { ObjectId } from "mongodb";
import { usersCollection, videosCollection } from "@/dao";
import {
  assertCanSpendCreditUsd,
  consumeCreditUsd,
  refundCreditUsd,
} from "@/service/billing/credits";
import { enqueueClipFrameJobs, stillBlocker } from "@/service/higgsfield/pipeline";
import { enqueueSubtitlePlateJobs } from "@/service/higgsfield/subtitle-plate-job";
import {
  enqueueVideoLockJobs,
  videoLocksReady,
} from "@/service/higgsfield/video-locks-pipeline";
import { planGenerateAllScenes } from "@/service/production-plan";

// After a new storyboard lands, queue every scene image. No-op until the
// character still and video locks exist, and no-op once any frame has started.
export async function enqueueSceneImagesForNewVideo(projectId: ObjectId) {
  const projects = await videosCollection();
  const project = await projects.findOne({ _id: projectId });
  if (!project?.phaseA) return;
  // Canvas planner videos draw frames only when a canvas frame node runs.
  if (project.canvasPlanOnly) return;
  const hasCast = (project.cast?.length ?? 0) > 0;
  if (!hasCast && !project.characterStillUrl) return;
  // Prop sheet / empty-set plates must finish first so frames can lock to them.
  if (!videoLocksReady(project)) {
    await enqueueVideoLockJobs(project).catch((error) => {
      console.error("[frames] video locks enqueue failed", { projectId, error });
    });
    return;
  }
  // Wait if a background character style blueprint is still generating.
  if (await stillBlocker(project)) return;
  const started = (project.frames || []).some(
    (frame) =>
      frame.submittedAt ||
      frame.status === "queued" ||
      frame.status === "in_progress" ||
      frame.status === "completed",
  );
  if (started) return;

  const plan = planGenerateAllScenes(project);
  if (plan.frames.length === 0 || plan.cost === 0) return;

  const skipBilling = Boolean(project.skipBilling);
  let spendKey: string | undefined;
  if (!skipBilling) {
    const users = await usersCollection();
    const user = await users.findOne({ clerkUserId: project.clerkUserId });
    if (!user) return;
    await assertCanSpendCreditUsd(user, plan.cost);
    spendKey = await consumeCreditUsd(project.clerkUserId, plan.cost);
  }
  try {
    // Flag Clip 1 (or all clips when autoProduceAllClips is enabled for Canvas) for automatic video generation.
    const autoClips = project.autoProduceAllClips
      ? Array.from(new Set(plan.frames))
      : plan.frames.includes(1)
        ? [1]
        : [];
    if (autoClips.length > 0) {
      await projects.updateOne(
        { _id: project._id },
        { $addToSet: { autoVideoClips: { $each: autoClips } }, $set: { updatedAt: new Date() } },
      );
    }
    await enqueueClipFrameJobs(project, plan.frames, spendKey);
    // One plate per clip; the plan cost above already includes them.
    await enqueueSubtitlePlateJobs(project, undefined, { spendKey });
  } catch (error) {
    if (!skipBilling && spendKey) {
      await refundCreditUsd(project.clerkUserId, plan.cost, spendKey);
    }
    throw error;
  }
}
