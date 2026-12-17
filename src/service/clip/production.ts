import { revalidatePath } from "next/cache";
import { ObjectId } from "mongodb";
import { requireAppUser } from "@/service/auth";
import {
  assertCanSpendCreditUsd,
  assertFreeTrialClipAllowed,
  consumeCreditUsd,
  refundCreditUsd,
} from "@/service/billing/credits";
import { resolveUserUsdBalance } from "@/service/billing/credit-balance";
import { mulUsd, toUsdUnits } from "@/service/billing/usd";
import { logServerUxEvent } from "@/service/analytics/ux-tracker";
import { videosCollection } from "@/dao";
import { claimAndStartClipVideo } from "@/service/clip/auto-video";
import { isStandaloneEngineSkillSlug } from "@/service/opencut/standalone-engine-slugs";
import { resumeStandaloneEngineRender } from "@/service/opencut/resume-standalone-engine";
import { cancelPendingClipVideo, markUnsentClipVideos } from "@/service/clip/cancel-pending-video";
import {
  enqueueClipFrameJobs,
  failUnsubmittedFrames,
  stillBlocker,
} from "@/service/higgsfield/pipeline";
import { enqueueSubtitlePlateJobs } from "@/service/higgsfield/subtitle-plate-job";
import { isProductionLike } from "@/service/project-status";
import {
  clipVideoCost,
  planGenerateAllVideos,
  clipStillQuote,
  planGenerateAllScenes,
  planRemaining,
  planSelected,
  subtitlePlateCost,
} from "@/service/production-plan";
import { isInheritedTalkingHeadStart } from "@/service/director/talking-head";
import { clipFrameCost } from "@/service/clip-stage";
import { clipDrawsNoEndStill } from "@/service/director/steady-stills";
import { toPublicVideo, type PublicVideo } from "@/presentation/serialize";
import { folderVideoPath } from "@/service/folder-video-path";
import type { Project } from "@/model/project";

// The editor flips to a placeholder immediately; the returned snapshot carries
// the server claim so a poll cannot drop that row before the file exists.
type EnqueueResult = { ok: true; project: PublicVideo } | { ok: false; error: string };

type RemainingResult =
  | { ok: true; project: PublicVideo; skipped: number[] }
  | { ok: false; error: string };

function revalidateProject(projectId: string) {
  try {
    revalidatePath("/app");
    revalidatePath(`/app/projects/${projectId}`);
    revalidatePath("/app/billing");
  } catch {
    // Outside request scope
  }
}

async function enqueuedVideo(project: Project): Promise<PublicVideo> {
  const projects = await videosCollection();
  const updated = await projects.findOne({ _id: project._id });
  try {
    revalidatePath(folderVideoPath(project.projectId?.toHexString(), project._id.toHexString()));
  } catch {
    // Outside request scope
  }
  return toPublicVideo(await markUnsentClipVideos(updated ?? project));
}

// A standalone swap or teleport clip is not a storyboard Hailuo job.
async function renderStandaloneEngine(project: Project): Promise<EnqueueResult | null> {
  if (!isStandaloneEngineSkillSlug(project.skillSlug)) return null;
  const resumed = await resumeStandaloneEngineRender(project);
  if (!resumed.ok) return { ok: false, error: resumed.error };
  revalidateProject(project._id.toHexString());
  return { ok: true, project: await enqueuedVideo(project) };
}

// Owner check + "storyboard approved" gate shared by every per-clip action.
async function loadProduction(
  projectId: string,
  clerkUserId: string,
): Promise<
  | { ok: true; project: Project & { phaseA: NonNullable<Project["phaseA"]> } }
  | { ok: false; error: string }
> {
  if (!ObjectId.isValid(projectId)) return { ok: false, error: "專案不存在" };
  const projects = await videosCollection();
  const project = await projects.findOne({ _id: new ObjectId(projectId), clerkUserId });
  if (!project?.phaseA) return { ok: false, error: "專案不存在" };
  if (!isProductionLike(project.status)) {
    return { ok: false, error: "分鏡尚未完成" };
  }
  return { ok: true, project: project as Project & { phaseA: NonNullable<Project["phaseA"]> } };
}

// Draw (or redraw) both frames of one clip. Cost: clipFrameCost (USD Credit, up to FRAMES_COST_USD).
export async function generateClipFramesAction(
  projectId: string,
  clipNumber: number,
): Promise<EnqueueResult> {
  try {
    const user = await requireAppUser();
    const loaded = await loadProduction(projectId, user.clerkUserId);
    if (!loaded.ok) return loaded;
    const { project } = loaded;

    const standaloneFrames = await renderStandaloneEngine(project);
    if (standaloneFrames) return standaloneFrames;

    const row = project.phaseA.clips.find((clip) => clip.clipNumber === clipNumber);
    if (!row) return { ok: false, error: "找不到這段分鏡" };

    // Redrawing deletes the clip's frame jobs; an in-flight one would be
    // stranded with its credit already spent, so wait for it to settle first.
    if (
      (project.frames || []).some(
        (frame) =>
          frame.clipNumber === clipNumber &&
          (frame.status === "queued" || frame.status === "in_progress"),
      )
    ) {
      return { ok: false, error: "這一段的分鏡圖還在產生中，請稍後再重畫" };
    }

    // Frames need the character lock; this also kicks the still off if missing.
    const blocker = await stillBlocker(project);
    if (blocker) return { ok: false, error: blocker };

    const frameCost = clipFrameCost(project, clipNumber);
    await assertCanSpendCreditUsd(user, frameCost);
    const spendKey = await consumeCreditUsd(user.clerkUserId, frameCost);

    // Anything older than this belongs to a previous attempt and cannot prove
    // that this one reached the provider.
    const attemptStartedAt = new Date();
    try {
      // One frames write + one jobs insert: start goes out now, end is queued
      // as its own task and released when the start file lands.
      await enqueueClipFrameJobs(project, [clipNumber], spendKey);
    } catch (error) {
      // Refund whatever never got a job (a frame with no job would sit
      // `queued` forever); a frame that did get one is reconciliation's.
      const message = error instanceof Error ? error.message : "分鏡圖送出失敗";
      const inherited = isInheritedTalkingHeadStart(project.skillSlug, clipNumber, "start");
      const skipEnd = clipDrawsNoEndStill(project, clipNumber);
      const missed = await failUnsubmittedFrames(
        project._id,
        clipNumber,
        message,
        attemptStartedAt,
        skipEnd ? ["end"] : inherited ? ["start"] : [],
        skipEnd ? { strict: true } : {},
      );
      if (missed > 0) {
        await refundCreditUsd(user.clerkUserId, mulUsd(missed, clipStillQuote(project, clipNumber).chargedUsd), spendKey);
      }
      throw error;
    }

    return { ok: true, project: await enqueuedVideo(project) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "產生畫格失敗",
    };
  }
}

// Produce (or reproduce) one clip's video. Cost: clipVideoCost (per second). Phase B + submit
// run in a background job; the clip is marked `queued` here so the UI flips at once.
export async function generateClipVideoAction(
  projectId: string,
  clipNumber: number,
): Promise<EnqueueResult> {
  try {
    const user = await requireAppUser();
    const loaded = await loadProduction(projectId, user.clerkUserId);
    if (!loaded.ok) return loaded;
    const { project } = loaded;

    const standaloneVideo = await renderStandaloneEngine(project);
    if (standaloneVideo) return standaloneVideo;

    const row = project.phaseA.clips.find((clip) => clip.clipNumber === clipNumber);
    if (!row) return { ok: false, error: "找不到這段分鏡" };

    const cost = clipVideoCost(project, clipNumber);
    const sub = await assertCanSpendCreditUsd(user, cost);
    const balance = resolveUserUsdBalance(user);
    try {
      assertFreeTrialClipAllowed({
        email: user.email,
        sub,
        clipNumber,
        bonusCreditUsd: balance.bonusCreditUsd,
        processedCheckoutIds: user.processedCheckoutIds,
        hasPaidForClip: toUsdUnits(balance.creditUsd) >= toUsdUnits(cost),
      });
    } catch (gateError) {
      logServerUxEvent(
        "ux_blocker_free_preview_second_clip_locked",
        {
          videoId: projectId,
          clipNumber,
          costUsd: cost,
          remainingCreditUsd: balance.creditUsd,
          error: gateError instanceof Error ? gateError.message : "請先訂閱方案",
        },
        {
          category: "blocker",
          clerkUserId: user.clerkUserId,
          userEmail: user.email,
        },
      );
      throw gateError;
    }

    if (!sub && clipNumber === 1) {
      logServerUxEvent(
        "free_preview_clip_submitted",
        {
          videoId: projectId,
          clipNumber,
          durationSeconds: row.durationSeconds,
          styleId: project.styleId,
          costUsd: cost,
          creditUsdBefore: balance.creditUsd,
        },
        {
          category: "onboarding",
          clerkUserId: user.clerkUserId,
          userEmail: user.email,
        },
      );
    }

    const started = await claimAndStartClipVideo(user.clerkUserId, project, clipNumber);
    if (!started.ok) return { ok: false, error: started.error };

    return { ok: true, project: await enqueuedVideo(project) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "產片失敗",
    };
  }
}

// Stop a clip video that is still in our queue. A request the provider already
// has cannot be pulled back.
export async function cancelPendingClipVideoAction(
  projectId: string,
  clipNumber: number,
): Promise<EnqueueResult> {
  try {
    const user = await requireAppUser();
    const loaded = await loadProduction(projectId, user.clerkUserId);
    if (!loaded.ok) return loaded;
    const cancelled = await cancelPendingClipVideo(user.clerkUserId, loaded.project, clipNumber);
    if (!cancelled.ok) return cancelled;
    return { ok: true, project: await enqueuedVideo(loaded.project) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "取消失敗",
    };
  }
}

// "補齊剩餘": frames for clips without them, videos for clips whose frames are
// ready. Each clip is charged and submitted on its own; failures are reported
// as `skipped` and never block the others.
export async function generateRemainingAction(
  projectId: string,
): Promise<RemainingResult> {
  try {
    const user = await requireAppUser();
    const loaded = await loadProduction(projectId, user.clerkUserId);
    if (!loaded.ok) return loaded;

    const standaloneRemaining = await renderStandaloneEngine(loaded.project);
    if (standaloneRemaining) {
      if (!standaloneRemaining.ok) return standaloneRemaining;
      return { ...standaloneRemaining, skipped: [] };
    }

    const plan = planRemaining(loaded.project);
    if (plan.cost === 0) return { ok: false, error: "沒有需要補齊的段落" };
    // Upfront balance check only; each clip below charges itself.
    await assertCanSpendCreditUsd(user, plan.cost);

    const skipped: number[] = [];
    let firstError = "";
    for (const clipNumber of plan.frames) {
      const result = await generateClipFramesAction(projectId, clipNumber);
      if (!result.ok) {
        skipped.push(clipNumber);
        firstError ||= result.error;
      }
    }
    for (const clipNumber of plan.videos) {
      const result = await generateClipVideoAction(projectId, clipNumber);
      if (!result.ok) {
        skipped.push(clipNumber);
        firstError ||= result.error;
      }
    }
    if (skipped.length === plan.frames.length + plan.videos.length) {
      return { ok: false, error: firstError || "補齊失敗" };
    }

    const projects = await videosCollection();
    const updated = await projects.findOne({ _id: loaded.project._id });
    revalidateProject(projectId);
    return { ok: true, project: toPublicVideo(updated!), skipped };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "補齊失敗",
    };
  }
}

// Filmstrip multi-select: frames or videos for the checked clips only. Each
// clip charges itself; ineligible or failed clips come back as `skipped`.
export async function generateSelectedClipsAction(
  projectId: string,
  clipNumbers: number[],
  kind: "frames" | "videos",
): Promise<RemainingResult> {
  try {
    const user = await requireAppUser();
    const loaded = await loadProduction(projectId, user.clerkUserId);
    if (!loaded.ok) return loaded;

    const standaloneSelected = await renderStandaloneEngine(loaded.project);
    if (standaloneSelected) {
      if (!standaloneSelected.ok) return standaloneSelected;
      return { ...standaloneSelected, skipped: [] };
    }

    // Client input: keep unique integer clip numbers only.
    const picks = Array.isArray(clipNumbers)
      ? [...new Set(clipNumbers.filter((n) => Number.isInteger(n)))]
      : [];
    if (kind !== "frames" && kind !== "videos") return { ok: false, error: "未知的產生類型" };
    const plan = planSelected(loaded.project, picks, kind);
    const targets = kind === "frames" ? plan.frames : plan.videos;
    if (targets.length === 0) {
      return {
        ok: false,
        error: kind === "frames" ? "選取的段落都在產生中" : "選取的段落都還沒有完成的畫格",
      };
    }
    await assertCanSpendCreditUsd(user, plan.cost);

    const skipped = picks.filter((clipNumber) => !targets.includes(clipNumber));
    let firstError = "";
    for (const clipNumber of targets) {
      const result =
        kind === "frames"
          ? await generateClipFramesAction(projectId, clipNumber)
          : await generateClipVideoAction(projectId, clipNumber);
      if (!result.ok) {
        skipped.push(clipNumber);
        firstError ||= result.error;
      }
    }
    if (skipped.length === picks.length) {
      return { ok: false, error: firstError || "產生失敗" };
    }

    const projects = await videosCollection();
    const updated = await projects.findOne({ _id: loaded.project._id });
    revalidateProject(projectId);
    return { ok: true, project: toPublicVideo(updated!), skipped };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "產生失敗",
    };
  }
}

// Draw both scene images for every clip that is not already drawing.
// Inserts the jobs and returns; provider work runs in the queue.
export async function generateAllSceneImagesAction(
  projectId: string,
): Promise<EnqueueResult> {
  try {
    const user = await requireAppUser();
    const loaded = await loadProduction(projectId, user.clerkUserId);
    if (!loaded.ok) return loaded;

    const standaloneScenes = await renderStandaloneEngine(loaded.project);
    if (standaloneScenes) return standaloneScenes;

    const plan = planGenerateAllScenes(loaded.project);
    if (plan.cost === 0) return { ok: false, error: "沒有可產生的分鏡圖" };
    const blocker = await stillBlocker(loaded.project);
    if (blocker) return { ok: false, error: blocker };
    await assertCanSpendCreditUsd(user, plan.cost);
    const spendKey = await consumeCreditUsd(user.clerkUserId, plan.cost);
    try {
      await enqueueClipFrameJobs(loaded.project, plan.frames, spendKey);
    } catch (error) {
      // Nothing was queued, so the whole spend (frames + plates) comes back.
      await refundCreditUsd(user.clerkUserId, plan.cost, spendKey);
      throw error;
    }
    try {
      // The plan cost already includes one plate per clip (overlay projects only).
      await enqueueSubtitlePlateJobs(loaded.project, undefined, { spendKey });
    } catch (error) {
      // Frames are queued and keep their credits; only the plate share returns.
      const plateCost = subtitlePlateCost(loaded.project);
      if (plateCost > 0) await refundCreditUsd(user.clerkUserId, plateCost, spendKey);
      throw error;
    }
    return { ok: true, project: await enqueuedVideo(loaded.project) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "產生分鏡圖失敗",
    };
  }
}

// Render every clip that still needs a video. Frames must already be ready.
export async function generateAllClipsAction(
  projectId: string,
): Promise<EnqueueResult> {
  try {
    const user = await requireAppUser();
    const loaded = await loadProduction(projectId, user.clerkUserId);
    if (!loaded.ok) return loaded;

    const standaloneClips = await renderStandaloneEngine(loaded.project);
    if (standaloneClips) return standaloneClips;

    const plan = planGenerateAllVideos(loaded.project);
    if (plan.videos.length === 0) return { ok: false, error: "畫格還沒全部完成，或沒有可產生的影片" };
    await assertCanSpendCreditUsd(user, plan.cost);

    let firstError = "";
    let started = 0;
    for (const clipNumber of plan.videos) {
      const result = await generateClipVideoAction(projectId, clipNumber);
      if (result.ok) started += 1;
      else firstError ||= result.error;
    }
    if (started === 0) return { ok: false, error: firstError || "產生影片失敗" };

    const projects = await videosCollection();
    const updated = await projects.findOne({ _id: loaded.project._id });
    revalidateProject(projectId);
    return { ok: true, project: toPublicVideo(updated!) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "產生影片失敗",
    };
  }
}
