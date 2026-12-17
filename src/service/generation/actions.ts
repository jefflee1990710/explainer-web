import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { ObjectId } from "mongodb";
import { requireAppUser, requireClerkUserId } from "@/service/auth";
import {
  assertCanSpendCreditUsd,
  consumeCreditUsd,
  refundCreditUsd,
} from "@/service/billing/credits";
import { mulUsd } from "@/service/billing/usd";
import { videosCollection } from "@/dao";
import { clipAppendNeedsKick } from "@/service/clip/clip-append";
import { clearEndStillChoice, endStillChoiceIsStale } from "@/service/director/camera-move";
import { hasDualBeatDraft, syncDualBeatFields } from "@/service/director/dual-beat";
import { refreshVideoLocksAfterStoryboardEdit } from "@/service/higgsfield/video-locks-pipeline";
import { spokenLineCopy } from "@/service/director/spoken-line";
import {
  scheduleClipAppendWorkerTask,
  scheduleStillWorkerTask,
} from "@/service/worker/schedule";
import { runStillJob } from "@/service/director/jobs";
import { persistFrameAnnotation } from "@/service/higgsfield/frame-annotation";
import { clipKeyframeUrls, planFrameSubmissions } from "@/service/higgsfield/clip-keyframes";
import { buildFramePrompt, framesWithClip } from "@/service/higgsfield/frame-prompts";
import { withWrittenCanvas } from "@/service/director/written-chinese";
import { loadRenderableStyle } from "@/service/style/renderable-style";
import {
  failUnsubmittedFrames,
  refreshProjectJobs,
  regenerateFrame,
  regenerateFrames,
  stillBlocker,
} from "@/service/higgsfield/pipeline";
import { enqueueSubtitlePlateJobs } from "@/service/higgsfield/subtitle-plate-job";
import { advanceExtendJobs } from "@/service/extend/pipeline";
import { advanceJutsuJobs } from "@/service/jutsu/pipeline";
import { advanceTeleportJobs } from "@/service/teleport/pipeline";
import { usesTalkingHeadSubtitleOverlay } from "@/service/director/subtitle-plate";
import { isProductionLike } from "@/service/project-status";
import {
  isInheritedTalkingHeadStart,
  isTalkingHeadSkill,
  withInheritedTalkingHeadStarts,
} from "@/service/director/talking-head";
import { clipFrameCost } from "@/service/clip-stage";
import { clipDrawsNoEndStill } from "@/service/director/steady-stills";
import { SUBTITLE_PLATE_COST_USD, clipStillQuote } from "@/service/production-plan";
import { toPublicVideo, type PublicVideo } from "@/presentation/serialize";
import type {
  ClipFrame,
  ClipStoryboardInput,
  FramePosition,
  FrameRevision,
  FrameRevisionInput,
} from "@/model/project";

type ProjectResult =
  | { ok: true; project: PublicVideo }
  | { ok: false; error: string };

// Director remarks are appended to the image prompt; keep them short.
const MAX_REMARK_LENGTH = 600;

function revalidateProject(projectId: string) {
  revalidatePath("/app");
  revalidatePath(`/app/projects/${projectId}`);
  revalidatePath("/app/billing");
}

// Storyboard approved → enter per-clip production (free).
export async function approveStoryboardAction(
  projectId: string,
): Promise<ProjectResult> {
  try {
    const user = await requireAppUser();
    if (!ObjectId.isValid(projectId)) {
      return { ok: false, error: "專案不存在" };
    }

    const projects = await videosCollection();
    const project = await projects.findOne({
      _id: new ObjectId(projectId),
      clerkUserId: user.clerkUserId,
    });
    if (!project?.phaseA) return { ok: false, error: "尚未有可核准的分鏡" };
    if (project.status !== "awaiting_approval") {
      return { ok: false, error: "這個專案目前不能核准分鏡" };
    }

    // Approval is free: it opens per-clip production. Frames and videos are
    // charged when each clip is generated.
    await projects.updateOne(
      { _id: project._id },
      {
        $set: { status: "production", updatedAt: new Date() },
        // `$set: { error: undefined }` would store null; clear the field instead.
        $unset: { stillError: "", error: "" },
      },
    );
    // Projects without a cast lock the character with a still; start it now so
    // it is usually ready before the first frame request.
    scheduleStillWorkerTask(project._id);

    const updated = await projects.findOne({ _id: project._id });
    revalidateProject(projectId);
    return { ok: true, project: toPublicVideo(updated!) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "核准分鏡失敗",
    };
  }
}

// Redo a single frame for FRAME_COST_USD while reviewing the timeline. The optional
// revision (director's remark + hand-drawn sketch over the current frame)
// steers the redo: the sketch is burned onto the frame, stored in Blob, and
// sent as the first reference image.
export async function regenerateFrameAction(
  projectId: string,
  clipNumber: number,
  position: FramePosition,
  revisionInput?: FrameRevisionInput,
): Promise<ProjectResult> {
  try {
    const user = await requireAppUser();
    if (!ObjectId.isValid(projectId)) {
      return { ok: false, error: "專案不存在" };
    }
    if (position !== "start" && position !== "end") {
      return { ok: false, error: "無效的分鏡圖位置" };
    }

    const projects = await videosCollection();
    const project = await projects.findOne({
      _id: new ObjectId(projectId),
      clerkUserId: user.clerkUserId,
    });
    if (!project?.phaseA) return { ok: false, error: "專案不存在" };
    const style = await loadRenderableStyle({
      styleId: project.styleId,
      ownerClerkUserId: project.clerkUserId,
    });
    if (!isProductionLike(project.status)) {
      return { ok: false, error: "分鏡尚未完成" };
    }
    const frame = project.frames?.find(
      (item) => item.clipNumber === clipNumber && item.position === position,
    );
    if (!frame) {
      if (position === "end" && clipDrawsNoEndStill(project, clipNumber)) {
        return { ok: false, error: "這段不產生結尾畫格" };
      }
      return { ok: false, error: "找不到這張分鏡圖" };
    }
    // A redo deletes the frame's current job, which would strand the credit
    // already spent on it; make the user wait for it to settle instead.
    if (frame.status === "queued" || frame.status === "in_progress") {
      return { ok: false, error: "這張分鏡圖還在產生中，請稍後再重畫" };
    }
    // An end redo needs the start file as its lock; without it the end would be
    // deferred with no job to send it, stranding the credit.
    if (position === "end" && !clipKeyframeUrls(project.frames, clipNumber).start) {
      return { ok: false, error: "起始畫格還沒有圖，請先完成起始畫格" };
    }
    if (isInheritedTalkingHeadStart(project.skillSlug, clipNumber, position)) {
      return { ok: false, error: "這張起始圖沿用上一段的結尾，請重畫上一段的結尾圖。" };
    }

    // Build the revision before charging so an upload failure costs nothing.
    const oldFrameSnapshot = [...(project.frames || [])];
    const remark = revisionInput?.remark?.trim().slice(0, MAX_REMARK_LENGTH);
    let revision: FrameRevision | undefined;
    if (revisionInput?.sketchDataUrl) {
      const baseImageUrl = frame.blobUrl || frame.outputUrl;
      if (frame.status !== "completed" || !baseImageUrl) {
        return { ok: false, error: "這張分鏡圖還沒有可標註的圖片" };
      }
      const annotatedUrl = await persistFrameAnnotation({
        projectId: project._id,
        clipNumber,
        position,
        baseImageUrl,
        sketchDataUrl: revisionInput.sketchDataUrl,
      });
      revision = { remark: remark || undefined, annotatedUrl };
    } else if (remark) {
      revision = { remark };
    }

    const frameCost = clipStillQuote(project, clipNumber).chargedUsd;
    await assertCanSpendCreditUsd(user, frameCost);
    const spendKey = await consumeCreditUsd(user.clerkUserId, frameCost);

    // Anything older than this belongs to a previous attempt and cannot prove
    // that this one was queued.
    const attemptStartedAt = new Date();
    try {
      await projects.updateOne(
        { _id: project._id },
        {
          $set: {
            updatedAt: new Date(),
            // Keep the prompt/revision actually used on the frame for later review.
            "frames.$[frame].prompt": buildFramePrompt(await withWrittenCanvas(project), clipNumber, position, {
              revision,
              style,
            }),
            ...(revision
              ? { "frames.$[frame].revision": revision }
              : {}),
          },
          ...(revision ? {} : { $unset: { "frames.$[frame].revision": "" } }),
        },
        {
          arrayFilters: [{ "frame.clipNumber": clipNumber, "frame.position": position }],
        },
      );
      await regenerateFrame(
        { ...project, frames: oldFrameSnapshot },
        clipNumber,
        position,
        revision,
        { spendKey },
      );
    } catch (error) {
      // A job queued by this attempt owns the credit (it refunds itself on
      // failure). Only when none exists, fail this frame and refund here; the
      // clip's other frame was not part of this redo and is never touched.
      const message = error instanceof Error ? error.message : "分鏡圖送出失敗";
      const missed = await failUnsubmittedFrames(
        project._id,
        clipNumber,
        message,
        attemptStartedAt,
        [position === "start" ? "end" : "start"],
        { strict: true },
      );
      if (missed > 0) {
        await refundCreditUsd(user.clerkUserId, mulUsd(missed, clipStillQuote(project, clipNumber).chargedUsd), spendKey);
      }
      throw error;
    }

    const updated = await projects.findOne({ _id: project._id });
    revalidateProject(projectId);
    return { ok: true, project: toPublicVideo(updated!) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "重新產生分鏡圖失敗",
    };
  }
}

// Redo one clip's subtitle plate for FRAME_COST_USD. The charge is refunded when no
// job gets queued; a plate job that fails later refunds itself.
export async function retrySubtitlePlateAction(
  projectId: string,
  clipNumber: number,
): Promise<ProjectResult> {
  try {
    const user = await requireAppUser();
    if (!ObjectId.isValid(projectId) || !Number.isInteger(clipNumber)) {
      return { ok: false, error: "專案不存在" };
    }

    const projects = await videosCollection();
    const project = await projects.findOne({
      _id: new ObjectId(projectId),
      clerkUserId: user.clerkUserId,
    });
    if (!project?.phaseA) return { ok: false, error: "專案不存在" };
    if (!isProductionLike(project.status)) {
      return { ok: false, error: "分鏡尚未完成" };
    }
    if (
      project.subtitleOverlay !== true ||
      !usesTalkingHeadSubtitleOverlay({ skillSlug: project.skillSlug, styleId: project.styleId })
    ) {
      return { ok: false, error: "這個專案不使用字幕圖" };
    }
    if (!project.phaseA.clips.some((clip) => clip.clipNumber === clipNumber)) {
      return { ok: false, error: "找不到這段分鏡" };
    }
    // A redo replaces the plate's job, which would strand the credit already spent on it.
    const plate = project.subtitlePlates?.find((item) => item.clipNumber === clipNumber);
    if (plate && (plate.status === "queued" || plate.status === "in_progress")) {
      return { ok: false, error: "這段的字幕圖還在產生中，請稍後再重試" };
    }

    await assertCanSpendCreditUsd(user, SUBTITLE_PLATE_COST_USD);
    const spendKey = await consumeCreditUsd(user.clerkUserId, SUBTITLE_PLATE_COST_USD);
    try {
      // Replaces only this clip's row and job; the row keeps the clip's current line.
      await enqueueSubtitlePlateJobs(project, [clipNumber], { spendKey });
    } catch (error) {
      // No job was left behind, so nothing will refund this charge but us.
      await refundCreditUsd(user.clerkUserId, SUBTITLE_PLATE_COST_USD, spendKey);
      throw error;
    }

    const updated = await projects.findOne({ _id: project._id });
    revalidateProject(projectId);
    return { ok: true, project: toPublicVideo(updated!) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "重新產生字幕圖失敗",
    };
  }
}

// Storyboard text feeds the image prompts; cap each field.
const MAX_STORYBOARD_FIELD_LENGTH = 1200;

function cleanField(value: unknown) {
  return typeof value === "string"
    ? value.trim().slice(0, MAX_STORYBOARD_FIELD_LENGTH)
    : "";
}

// Rewrite one clip's storyboard while reviewing frames (free). With
// `regenerate`, that clip's start + end frames are redrawn from the new text
// (FRAME_COST_USD each). The previous clip's end-frame prompt is refreshed too since
// it hands off to this clip's scene, but it is not redrawn automatically.
export async function updateClipStoryboardAction(
  projectId: string,
  clipNumber: number,
  input: ClipStoryboardInput,
  options?: { regenerate?: boolean },
): Promise<ProjectResult> {
  try {
    const user = await requireAppUser();
    if (!ObjectId.isValid(projectId)) {
      return { ok: false, error: "專案不存在" };
    }

    const clean: ClipStoryboardInput = syncDualBeatFields({
      explainerScene: cleanField(input?.explainerScene),
      motionCamera: cleanField(input?.motionCamera),
      englishVo: cleanField(input?.englishVo),
      startScene: cleanField(input?.startScene),
      endScene: cleanField(input?.endScene),
      startVo: cleanField(input?.startVo),
      endVo: cleanField(input?.endVo),
    });
    if (hasDualBeatDraft(clean)) {
      if (!clean.startScene || !clean.endScene) {
        return { ok: false, error: "起始與結尾畫面不能空白" };
      }
    } else if (!clean.explainerScene) {
      return { ok: false, error: "畫面描述不能空白" };
    }

    const projects = await videosCollection();
    const project = await projects.findOne({
      _id: new ObjectId(projectId),
      clerkUserId: user.clerkUserId,
    });
    if (!project?.phaseA) return { ok: false, error: "專案不存在" };
    const style = await loadRenderableStyle({
      styleId: project.styleId,
      ownerClerkUserId: project.clerkUserId,
    });
    const spoken = spokenLineCopy(project.skillSlug);
    if (hasDualBeatDraft(clean) && (!clean.startVo || !clean.endVo)) {
      return { ok: false, error: spoken.dualEmptyError };
    }
    if (!hasDualBeatDraft(clean) && !clean.englishVo) {
      return { ok: false, error: spoken.emptyError };
    }
    if (!isProductionLike(project.status)) {
      return { ok: false, error: "分鏡尚未完成" };
    }
    const clipIndex = project.phaseA.clips.findIndex(
      (clip) => clip.clipNumber === clipNumber,
    );
    if (clipIndex < 0) return { ok: false, error: "找不到這段分鏡" };

    const regenerate = options?.regenerate === true;
    // Same as a single redo: regenerating would delete in-flight frame jobs
    // whose credits are already spent, so wait for them to settle first.
    if (
      regenerate &&
      (project.frames || []).some(
        (frame) =>
          frame.clipNumber === clipNumber &&
          (frame.status === "queued" || frame.status === "in_progress"),
      )
    ) {
      return { ok: false, error: "這一段的分鏡圖還在產生中，請稍後再重畫" };
    }

    const skipEnd = clipDrawsNoEndStill(project, clipNumber);
    const cost = regenerate ? clipFrameCost(project, clipNumber) : 0;
    if (regenerate) await assertCanSpendCreditUsd(user, cost);

    // Apply the edit in memory first so frame prompts are rebuilt from the new text.
    const editedAt = new Date().toISOString();
    const clips = project.phaseA.clips.map((clip, index) => {
      if (index !== clipIndex) return clip;
      const next = { ...clip, ...clean, editedAt };
      return endStillChoiceIsStale(clip, next) ? clearEndStillChoice(next) : next;
    });
    // Persist the storyboard first so lock planning reads the new text.
    await projects.updateOne(
      { _id: project._id },
      { $set: { "phaseA.clips": clips, updatedAt: new Date() } },
    );
    // Re-plan props / sets; fingerprint match keeps existing lock files.
    await refreshVideoLocksAfterStoryboardEdit(project._id);

    const locked = (await projects.findOne({ _id: project._id })) || project;
    const nextProject = await withWrittenCanvas({
      ...locked,
      phaseA: { ...locked.phaseA!, clips: locked.phaseA?.clips || clips },
    });

    // Frames need the character lock and video locks before they can be redrawn.
    if (regenerate) {
      const blocker = await stillBlocker(locked);
      if (blocker) return { ok: false, error: blocker };
    }

    // With `regenerate`, this clip gets fresh queued entries (old sketches
    // described the old scene). Otherwise only refresh prompts for this clip
    // and the previous clip's end frame, which hands off to it.
    const frames: ClipFrame[] = regenerate
      ? withInheritedTalkingHeadStarts(framesWithClip(nextProject, clipNumber, style), project.skillSlug)
      : (project.frames || []).map((frame) => {
          const own = frame.clipNumber === clipNumber;
          const handoff = frame.clipNumber === clipNumber - 1 && frame.position === "end";
          if (!own && !handoff) return frame;
          return {
            ...frame,
            prompt: buildFramePrompt(nextProject, frame.clipNumber, frame.position, {
              revision: frame.revision,
              style,
            }),
          };
        });

    const spendKey = regenerate
      ? await consumeCreditUsd(user.clerkUserId, cost)
      : undefined;
    try {
      await projects.updateOne(
        { _id: project._id },
        { $set: { frames, updatedAt: new Date() } },
      );
    } catch (error) {
      // Write failed before anything went out → give back the full charge.
      if (regenerate && spendKey) await refundCreditUsd(user.clerkUserId, cost, spendKey);
      throw error;
    }

    if (regenerate) {
      // Anything older than this belongs to a previous attempt and cannot prove
      // that this one reached the provider.
      const attemptStartedAt = new Date();
      const targets = skipEnd
        ? [{ clipNumber, position: "start" as const }]
        : [
            { clipNumber, position: "start" as const },
            { clipNumber, position: "end" as const },
          ];
      const { deferred } = planFrameSubmissions(targets, frames, {
        startsFollowFirstClip: isTalkingHeadSkill(project.skillSlug),
      });
      try {
        // Pass locked.frames so regenerateFrames can collect and delete old frame/video blobs.
        await regenerateFrames({ ...nextProject, frames: locked.frames }, targets, spendKey);
      } catch (error) {
        // The two frames go out one at a time, so the first may already have a
        // live job: that one is reconciliation's to finish and refund. Fail and
        // refund only the entries that never reached the provider, otherwise
        // they would sit `queued` with no job behind them. A deferred end stays
        // queued only when the start job exists; if the start never went out,
        // the end is failed and refunded too.
        const message = error instanceof Error ? error.message : "分鏡圖送出失敗";
        const missed = await failUnsubmittedFrames(
          project._id,
          clipNumber,
          message,
          attemptStartedAt,
          [
            ...deferred.map((target) => target.position),
            ...(isInheritedTalkingHeadStart(project.skillSlug, clipNumber, "start")
              ? ["start" as const]
              : []),
            ...(skipEnd ? ["end" as const] : []),
          ],
          skipEnd ? { strict: true } : {},
        );
        if (missed > 0) {
          await refundCreditUsd(user.clerkUserId, mulUsd(missed, clipStillQuote(project, clipNumber).chargedUsd), spendKey);
        }
        throw error;
      }
    }

    const updated = await projects.findOne({ _id: project._id });
    revalidateProject(projectId);
    return { ok: true, project: toPublicVideo(updated!) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "更新分鏡失敗",
    };
  }
}

// Poll target for every in-flight state; refreshes provider jobs while
// images or videos are being generated.
export async function refreshGenerationAction(
  projectId: string,
): Promise<ProjectResult> {
  try {
    // Polled every few seconds: Clerk id only, no user/affiliate round-trips.
    const clerkUserId = await requireClerkUserId();
    if (!ObjectId.isValid(projectId)) {
      return { ok: false, error: "專案不存在" };
    }
    const id = new ObjectId(projectId);
    const projects = await videosCollection();
    const project = await projects.findOne({ _id: id, clerkUserId });
    if (!project) return { ok: false, error: "專案不存在" };
    // A queued clip write whose worker died is started again from this poll.
    if (clipAppendNeedsKick(project)) {
      const appendVideoId = project._id;
      scheduleClipAppendWorkerTask(appendVideoId);
    }

    // Pending jobs, plus completed ones that never stored a file.
    await Promise.all([
      advanceJutsuJobs(clerkUserId).catch((error) => {
        console.error("[scro-swap] refresh advance failed", { projectId, error });
      }),
      advanceTeleportJobs(clerkUserId).catch((error) => {
        console.error("[teleport] refresh advance failed", { projectId, error });
      }),
      advanceExtendJobs(clerkUserId).catch((error) => {
        console.error("[extend-video] refresh advance failed", { projectId, error });
      }),
    ]);
    if (isProductionLike(project.status)) {
      await refreshProjectJobs(id);
    }

    const updated = await projects.findOne({ _id: id });
    return { ok: true, project: toPublicVideo(updated!) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "更新進度失敗",
    };
  }
}
