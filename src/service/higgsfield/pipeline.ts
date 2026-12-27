import { ObjectId } from "mongodb";
import { syncVideoLockJob } from "@/service/higgsfield/video-locks-pipeline";
import { mergeReadySubtitleFrames } from "@/service/higgsfield/merge-subtitle-frames";
import {
  dispatchSelfSyncingJobStatus,
  isSelfSyncingJobKind,
  isVideoLockJobKind,
} from "@/service/generation/job-registry";
import {
  generationJobsCollection,
  videosCollection,
} from "@/dao";
import { refundCreditUsd } from "@/service/billing/credits";
import { flattenToCanvas, stripLetterboxBars } from "@/service/higgsfield/flatten";
import { sceneTextNegativePrompt, resolveSceneText } from "@/service/director/scene-text";
import {
  IDEOGRAM_PROMPT_MAX,
  imageModelForSubmit,
  resolveImageRoute,
} from "@/service/generation/image-backend";
import { promptForFrameSubmit } from "@/service/clip/frame-prompt-chat";
import {
  diagramEndFrameUsesStartMotion,
  writeEndFramePromptFromStart,
} from "@/service/higgsfield/end-frame-from-start";
import { resolveClipProject } from "@/service/clip/clip-context";
import { frameSubmitPlan, framesWithClipsReady, resolveClipStyleId } from "@/service/higgsfield/frame-prompts";
import {
  clipDrawsNoEndStill,
  clipEndIsNextStart,
  clipSkipsEndStill,
} from "@/service/director/steady-stills";
import { usesTalkingHeadSubtitleOverlay } from "@/service/director/subtitle-plate";
import { isDiagramExplainerSkill } from "@/service/director/explainer-family";
import { withWrittenCanvas } from "@/service/director/written-chinese";
import { ensureFramePromptFits } from "@/service/higgsfield/shorten-frame-prompt";
import { hydrateStyles } from "@/service/style/load-style";
import { loadRenderableStyle } from "@/service/style/renderable-style";
import {
  gradeRealisticVideoBuffer,
  gradeTalkingHeadSensorTextureBuffer,
} from "@/service/style/realistic-grade";
import { isRealisticStyle, isSelfShotCreatorSkill, lockRealisticVideoLight } from "@/service/style/realistic-light";
import type { StylePromptSlice } from "@/service/style";
import { withoutOnScreenTextInstructions } from "@/service/style/prompts";
import {
  orphanQueuedClips,
  orphanQueuedFrames,
  positionsToFail,
  unsubmittedPositions,
} from "@/service/higgsfield/job-attempts";
import {
  fetchHiggsfieldStatus,
  mediaUrlFromResponse,
  submitClipVideo,
  submitImage,
} from "@/service/higgsfield/generate";
import { jobNeedsRefresh, settleProviderStatus, userFacingJobError } from "@/service/higgsfield/job-status";
import { persistBuffer, persistMedia } from "@/service/higgsfield/persist";
import {
  DEFAULT_SPEECH_ONSET_SECONDS,
  isElevenLabsConfigured,
  synthesizeSpeechWithTimestamps,
  withTimedLipSyncPrompt,
} from "@/service/voice/elevenlabs";
import {
  clipVideoModel,
  clipKeyframeUrls,
  planFrameSubmissions,
  usesHeyGenAvatarIvForSkill,
  videoKeyframeUrls,
} from "@/service/higgsfield/clip-keyframes";
import {
  nextProjectStatus,
  keepOnScreenPaintOnClips,
  reconcileClips,
  reconcileFrames,
} from "@/service/higgsfield/reconcile";
import { scheduleGenerationFinishedEmail } from "@/service/notify/generation-email";
import { queueReelIfReady } from "@/service/reel/enqueue";
import {
  collectClipVideoBlobUrls,
  collectFrameBlobUrls,
} from "@/service/video/storage";
import { deleteExplainerBlobUrls } from "@/util/blob/delete-urls";
import { trimClipSmoothSilence } from "@/service/voice/smooth-silence";
import { voiceSwapVoiceId } from "@/model/character-voice-sample";
import { speedNarrationMp3, stripVideoAudio, swapClipVoice } from "@/service/voice/voice-swap";
import { EXPLAINER_NARRATION_TEMPO } from "@/service/director/speech-pace";
import { fitQuotedAudio } from "@/service/generation/quoted-audio";
import { blobStoreHost, isBrandAssetUrl } from "@/service/video-edit/edit-state";
import { fetchBuffer } from "@/service/reel/concat";
import { narratorVoiceId, resolveVoiceSwapId } from "@/service/voice/voice-swap-target";
import {
  heyGenAvatarIvMotionPrompt,
  OPENROUTER_HEYGEN_AVATAR_IV_VIDEO_MODEL,
} from "@/service/openrouter/generate";
import { withCurrentCharacterVoices } from "@/service/character/voice-cast";
import { mediaSrc } from "@/util/media-src";
import { isDualBeatSkill } from "@/service/director/dual-beat";
import {
  isEditorialInterviewSkill,
  isSilentOutfitSkill,
  isTalkingBrollSkill,
  skillUsesOnScreenLipSync,
} from "@/service/director/skill-rules";
import {
  syncProjectCastFromCharacters,
  withSceneCharacterLocks,
} from "@/service/higgsfield/scene-character-lock";
import { resolveClipExtendReferences } from "@/service/opencut/clip-extend-refs";
import { storyboardClipVideoEngine } from "@/service/comfy/clip-video-route";
import { gpuFeaturesClosed, GPU_FEATURES_CLOSED_ERROR } from "@/service/comfy/gpu-features";
import { submitComfyStoryboardClipVideo } from "@/service/comfy/submit-clip-video";
import {
  COMFY_H3_REF2VA_VIDEO_MODEL,
  simpleRef2VaReferences,
  usesSimpleRef2Va,
  usesStoryRef2Va,
} from "@/service/comfy/simple-ref2va";
import { resolvePerformance } from "@/service/director/performance";
import { resolveRunSkill } from "@/service/director/run-skill";
import { talkingShotForSkill } from "@/service/director/talking-performance";
import {
  MINIMAX_H3_REFERENCE_MODEL,
  submitTalkingHeadFollowVideo,
  talkingHeadFollowPrompt,
} from "@/service/minimax/talking-head-reference";
import { loadStoredSkill } from "@/service/director/load-skill";
import { chainsClipStarts } from "@/service/director/clip-continuity";
import {
  isInheritedTalkingHeadStart,
  isTalkingHeadSkill,
  TALKING_HEAD_MAX_SECONDS,
  TALKING_HEAD_SKILL_SLUG,
  withInheritedTalkingHeadStarts,
} from "@/service/director/talking-head";
import { billedVideoSeconds, chargedClipUsd, FRAME_COST_USD, MAX_VIDEO_SECONDS, STUCK_CLAIM_MS } from "@/service/production-plan";
import { clipStillQuote, frameRefundUsd } from "@/service/clip-stage";
import { PermanentJobError, SUBMIT_LOCK_MS } from "@/service/generation/task-policy";
import { isSilentSpokenLine, lockDialogueSpeech } from "@/service/director/spoken-line";
import { withCantonesePronunciation } from "@/service/voice/cantonese-pronunciation";
import { toSent, type Sent } from "@/service/generation/sent";
import { frameJobDocs } from "@/service/generation/frame-jobs";
import {
  claimFailure,
  insertPendingJob,
  insertPendingJobs,
  kickJob,
} from "@/service/generation/task-store";
import type { GenerationJob, GenerationStatus } from "@/model/generation-job";
import type {
  FramePosition,
  FrameRevision,
  PhaseBPrompt,
  Project,
} from "@/model/project";
import type { Skill } from "@/model/skill";

// ---------- prompts ----------

function stillPrompt(project: Project, style: StylePromptSlice) {
  const lock = project.phaseA?.characterLock || "default explainer everyman";
  return [
    `Character visual lock still for a ${style.name} short video.`,
    `Canvas: ${withoutOnScreenTextInstructions(style.canvas)}. Look: ${withoutOnScreenTextInstructions(style.look)}. Never: ${withoutOnScreenTextInstructions(style.negatives)}.`,
    `Front three-quarter standing pose, identical character: ${lock}.`,
    `Aspect ratio ${project.aspectRatio}.`,
  ].join(" ");
}

async function loadSkill(project: Project): Promise<Skill> {
  const skill = await loadStoredSkill(project.skillId);
  if (!skill) throw new Error("找不到風格");
  return resolveRunSkill(skill);
}

// ---------- character still (free) ----------

// Send the character lock still to the provider (free). No job write.
export async function sendStill(project: Project): Promise<Sent> {
  const style = await loadRenderableStyle({
    styleId: project.styleId,
    ownerClerkUserId: project.clerkUserId,
  });
  const realistic = isRealisticStyle(style);
  const skill = await loadSkill(project);
  const model = imageModelForSubmit(resolveImageRoute(), Boolean(project.characterImageUrl));
  const submitted = await submitImage({
    model,
    prompt: stillPrompt(project, style),
    aspectRatio: project.aspectRatio,
    quality: realistic ? "high" : skill.higgsfieldDefaults.imageQuality || "medium",
    resolution: realistic ? "2k" : skill.higgsfieldDefaults.imageResolution || "1k",
    referenceImageUrls: [project.characterImageUrl],
  });
  return toSent(model, submitted);
}

// Projects without a cast lock the character with a generated still. Submit it
// once; failed attempts are replaced. No-op when a cast or a still already exists.
export async function submitStillIfNeeded(project: Project) {
  if (project.cast && project.cast.length > 0) return;
  if (project.characterStillUrl) return;
  const jobs = await generationJobsCollection();
  const projects = await videosCollection();

  await jobs.deleteMany({
    projectId: project._id,
    kind: "still",
    status: { $in: ["failed", "nsfw"] },
  });
  const existing = await jobs.findOne({ projectId: project._id, kind: "still" });
  if (existing) return;

  const id = await insertPendingJob({ projectId: project._id, clipIndex: -1, kind: "still" });
  kickJob(id);
  await projects.updateOne(
    { _id: project._id },
    { $unset: { stillError: "" }, $set: { updatedAt: new Date() } },
  );
}

// Frames need the character lock. Returns a user-facing reason to wait (and
// kicks the still off) or null when frames may be submitted now.
export async function stillBlocker(project: Project): Promise<string | null> {
  const clipCastMembers = (project.phaseA?.clips || []).flatMap((c) => c.cast || []);
  const allCastMembers = [...(project.cast || []), ...clipCastMembers];
  if (allCastMembers.length > 0) {
    const { charactersCollection } = await import("@/dao");
    const characters = await charactersCollection();
    const charIds = Array.from(
      new Map(allCastMembers.map((m) => [m.characterId.toHexString(), m.characterId])).values(),
    );
    const docs = await characters.find({ _id: { $in: charIds } }).toArray();
    const synced = syncProjectCastFromCharacters(project, docs);
    if (synced.changed) {
      if (synced.updatedCast) project.cast = synced.updatedCast;
      if (project.phaseA && synced.updatedClips) {
        project.phaseA = { ...project.phaseA, clips: synced.updatedClips };
      }
      const projects = await videosCollection();
      await projects
        .updateOne(
          { _id: project._id },
          {
            $set: {
              ...(synced.updatedCast ? { cast: synced.updatedCast } : {}),
              ...(synced.updatedClips ? { "phaseA.clips": synced.updatedClips } : {}),
              updatedAt: new Date(),
            },
          },
        )
        .catch(() => {});
    }
    if (synced.pending) {
      return "角色風格藍圖正在產生，請稍候再試";
    }
  }
  if (!(project.cast && project.cast.length > 0) && !project.characterStillUrl) {
    await submitStillIfNeeded(project);
    return "角色定裝圖正在產生，請稍候再試";
  }
  const { videoLocksBlocker } = await import("@/service/higgsfield/video-locks-pipeline");
  return videoLocksBlocker(project);
}

// ---------- frames ----------

// Send one frame to the provider. The revision comes from the stored frame so
// a retry rebuilds exactly what the user asked for. End stills attach this
// clip's start image as the composition lock; blueprints follow. No job write.
export async function sendFrame(
  project: Project,
  clipNumber: number,
  position: FramePosition,
): Promise<Sent> {
  // Resolve per-clip director, style, cast, and language overrides before building the frame request.
  project = resolveClipProject(project, clipNumber);
  const clipStyleId = resolveClipStyleId(project, clipNumber) ?? project.styleId;
  const style = await loadRenderableStyle({
    styleId: clipStyleId,
    ownerClerkUserId: project.clerkUserId,
  });
  const skill = await loadSkill(project);
  const storedFrame = project.frames?.find(
    (frame) => frame.clipNumber === clipNumber && frame.position === position,
  );
  const revision = storedFrame?.revision;
  const sceneText = resolveSceneText(project);
  const canvasProject = await withWrittenCanvas(project);
  const plan = frameSubmitPlan(canvasProject, clipNumber, position, revision, style);
  // A chat edit is sent as stored. Other stills are rebuilt from the storyboard.
  let promptSource = promptForFrameSubmit({
    storedPrompt: storedFrame?.prompt,
    promptEdited: storedFrame?.promptEdited,
    builtPrompt: plan.prompt,
  });
  // Diagram end stills: look at the start image and motionCamera, then write a
  // short landed-state prompt. The start image stays attached on the image request.
  const startImageUrl = plan.anchor?.kind === "clip-start" ? plan.anchor.url : undefined;
  const clipRow = canvasProject.phaseA?.clips.find((clip) => clip.clipNumber === clipNumber);
  const clipMotion = clipRow?.motionCamera;
  if (
    startImageUrl &&
    clipMotion?.trim() &&
    diagramEndFrameUsesStartMotion({
      skillSlug: project.skillSlug,
      position,
      promptEdited: storedFrame?.promptEdited,
      startImageUrl,
      hasRevision: Boolean(revision?.remark?.trim() || revision?.annotatedUrl),
    })
  ) {
    try {
      promptSource = await writeEndFramePromptFromStart({
        startImageUrl,
        motionCamera: clipMotion,
        endScene: clipRow?.endScene || clipRow?.explainerScene,
        aspectRatio: project.aspectRatio,
        language: sceneText.language,
      });
    } catch (error) {
      console.error("end frame prompt from start image failed", error);
    }
  }
  // Over the model's cap, Gemini compresses the prompt before the image request.
  const route = resolveImageRoute(sceneText.language, project.skillSlug);
  const prompt = route.model.startsWith("ideogram/")
    ? await ensureFramePromptFits(promptSource, undefined, IDEOGRAM_PROMPT_MAX)
    : await ensureFramePromptFits(promptSource);
  if (!storedFrame?.promptEdited && prompt !== storedFrame?.prompt) {
    const projects = await videosCollection();
    await projects
      .updateOne(
        { _id: project._id },
        { $set: { "frames.$[frame].prompt": prompt, updatedAt: new Date() } },
        { arrayFilters: [{ "frame.clipNumber": clipNumber, "frame.position": position }] },
      )
      .catch(() => {});
  }
  // A turnaround sheet shows the same person many times. Send the character board / standing lock
  // together with the original uploaded photo (for realistic / talking-head) so likeness matches the real person 100%.
  const realistic = isRealisticStyle(style);
  const locked =
    project.cast && project.cast.length > 0
      ? await withSceneCharacterLocks(project.cast, plan.refs, {
          includeOriginalPhoto: realistic || project.skillSlug === TALKING_HEAD_SKILL_SLUG,
        })
      : plan.refs;
  // The previous still's caption is what Grok copies. Keep the character
  // blueprint and drop that still so the quoted line is drawn fresh.
  const refs = route.model.startsWith("xai/grok-imagine")
    ? locked.filter((url) => url !== plan.anchor?.url)
    : locked;
  const finalPrompt = prompt;
  const model = imageModelForSubmit(route, refs.length > 0);
  const submitted = await submitImage({
    model,
    prompt: finalPrompt,
    aspectRatio: project.aspectRatio,
    quality: realistic ? "high" : skill.higgsfieldDefaults.imageQuality || "medium",
    resolution: (storedFrame?.stillQuote ?? clipStillQuote(project, clipNumber)).resolution,
    negativePrompt: sceneTextNegativePrompt(sceneText.enabled, sceneText.inWorldLabels),
    sceneTextLanguage: sceneText.language,
    skillSlug: project.skillSlug,
    referenceImageUrls: refs,
  });
  return toSent(model, submitted);
}

export type FrameTarget = {
  clipNumber: number;
  position: FramePosition;
  // Director's remark / annotated reference for this redo, if any.
  revision?: FrameRevision;
  // Send the prompt already stored on the frame instead of rebuilding it.
  useStoredPrompt?: boolean;
};

// One insert for a click's frame jobs: ready stills are kicked now, ends
// without a start file sit `pending` + `awaits: "start"` so the task list
// shows both tasks and the start's completion releases the end.
async function insertFrameJobs(
  project: Project,
  ready: FrameTarget[],
  deferred: FrameTarget[],
  options?: { startsFollowFirstClip?: boolean },
) {
  const ids = await insertPendingJobs(
    frameJobDocs(project._id, ready, deferred, new Date(), {
      startsFollowFirstClip:
        options?.startsFollowFirstClip ?? isTalkingHeadSkill(project.skillSlug),
    }),
  );
  ids.slice(0, ready.length).forEach((id) => kickJob(id));
}

// Queue one or more frames (caller already charged FRAME_COST_USD each). Each old
// job is replaced, the frame is stamped `submittedAt`, and the project sits in
// `production` until the jobs settle. `project` must carry the storyboard the
// prompts should be built from, and the DB must hold the same storyboard and
// revision since the sender rebuilds from it (re-fetch after editing a clip).
export async function regenerateFrames(project: Project, targets: FrameTarget[], spendKey?: string) {
  const drawable = targets.filter((target) => {
    const clipProj = resolveClipProject(project, target.clipNumber);
    return !isInheritedTalkingHeadStart(clipProj.skillSlug, target.clipNumber, target.position);
  });
  if (drawable.length === 0) return { deferred: [] as FrameTarget[] };
  targets = [...drawable];
  // For talking-head, if a clip has no next clip's start scene (last clip) and its start
  // is being generated while no completed end frame exists, automatically include its end frame.
  for (const target of drawable) {
    if (
      target.position === "start" &&
      !clipDrawsNoEndStill(project, target.clipNumber) &&
      !targets.some((t) => t.clipNumber === target.clipNumber && t.position === "end")
    ) {
      const existingEnd = project.frames?.find(
        (f) => f.clipNumber === target.clipNumber && f.position === "end",
      );
      if (!existingEnd || !mediaSrc(existingEnd)) {
        targets.push({ clipNumber: target.clipNumber, position: "end" });
      }
    }
  }
  const jobs = await generationJobsCollection();
  const projects = await videosCollection();
  const submittedAt = new Date().toISOString();
  const startsFollowFirstClip = targets.every((target) =>
    isTalkingHeadSkill(resolveClipProject(project, target.clipNumber).skillSlug),
  );
  const { ready, deferred } = planFrameSubmissions(targets, project.frames, {
    startsFollowFirstClip,
  });
  const styleById = new Map<string, Awaited<ReturnType<typeof loadRenderableStyle>>>();
  const targetStyleIds = Array.from(
    new Set(
      targets
        .map((t) => {
          const clipProj = resolveClipProject(project, t.clipNumber);
          return resolveClipStyleId(clipProj, t.clipNumber) || clipProj.styleId;
        })
        .filter((id): id is string => Boolean(id)),
    ),
  );
  await Promise.all(
    (targetStyleIds.length > 0 ? targetStyleIds : [project.styleId]).map(async (id) => {
      const loaded = await loadRenderableStyle({
        styleId: id,
        ownerClerkUserId: project.clerkUserId,
      });
      styleById.set(id || "", loaded);
    }),
  );
  const fallbackStyle = styleById.values().next().value!;

  const frameJobFilter = {
    projectId: project._id,
    kind: "frame" as const,
    $or: targets.map((target) => ({
      clipIndex: target.clipNumber - 1,
      framePosition: target.position,
    })),
  };
  const targetClipNumbers = [...new Set(targets.map((target) => target.clipNumber))];
  const removableVideoClips = targetClipNumbers.filter((clipNumber) => {
    const existing = project.clips.find((clip) => clip.clipNumber === clipNumber);
    return existing && existing.status !== "queued" && existing.status !== "in_progress";
  });
  const [oldFrameJobs, oldVideoJobs] = await Promise.all([
    jobs.find(frameJobFilter).toArray(),
    removableVideoClips.length > 0
      ? jobs
          .find({
            projectId: project._id,
            kind: "video",
            clipIndex: { $in: removableVideoClips.map((clipNumber) => clipNumber - 1) },
          })
          .toArray()
      : Promise.resolve([]),
  ]);
  const keepRevisionUrls = targets
    .map((target) => target.revision?.annotatedUrl)
    .filter((url): url is string => Boolean(url));
  const oldUrls = [
    ...collectFrameBlobUrls(project.frames, targets, oldFrameJobs, keepRevisionUrls),
    ...collectClipVideoBlobUrls(project, removableVideoClips, oldVideoJobs),
  ];

  await Promise.all([
    jobs.deleteMany(frameJobFilter),
    removableVideoClips.length > 0
      ? jobs.deleteMany({
          projectId: project._id,
          kind: "video",
          clipIndex: { $in: removableVideoClips.map((clipNumber) => clipNumber - 1) },
        })
      : Promise.resolve(),
    deleteExplainerBlobUrls(oldUrls),
  ]);
  if (removableVideoClips.length > 0) {
    await projects.updateOne(
      { _id: project._id },
      {
        $pull: { clips: { clipNumber: { $in: removableVideoClips } } },
        $unset: {
          reelUrl: "",
          reelStatus: "",
          reelFingerprint: "",
          reelError: "",
          reelStep: "",
          reelAttempts: "",
          finalUrl: "",
          finalStatus: "",
          finalFingerprint: "",
          finalError: "",
          finalQueuedAt: "",
        },
      },
    );
  }
  // Frames first, then the jobs: reconcile only trusts jobs created at or
  // after `submittedAt`. `$unset` rather than `$set: undefined` so the
  // previous failure message never lingers as `null`.
  const canvasProject = await withWrittenCanvas(project);
  await Promise.all(
    targets.map((target) => {
      const stored = (project.frames || []).find(
        (frame) => frame.clipNumber === target.clipNumber && frame.position === target.position,
      );
      const targetProj = resolveClipProject(canvasProject, target.clipNumber);
      const clipStyle =
        styleById.get(resolveClipStyleId(targetProj, target.clipNumber) || targetProj.styleId || "") ??
        fallbackStyle;
      const built = frameSubmitPlan(
        targetProj,
        target.clipNumber,
        target.position,
        target.revision,
        clipStyle,
      ).prompt;
      const useStored = Boolean(target.useStoredPrompt && stored?.prompt?.trim());
      const prompt = promptForFrameSubmit({
        storedPrompt: stored?.prompt,
        useStoredPrompt: target.useStoredPrompt,
        builtPrompt: built,
      });
      if (!stored) {
        return projects.updateOne(
          { _id: project._id },
          {
            $push: {
              frames: {
                clipNumber: target.clipNumber,
                position: target.position,
                stillQuote: clipStillQuote(project, target.clipNumber),
                ...(spendKey ? { spendKey } : {}),
                status: "queued" as const,
                submittedAt,
                prompt,
              },
            },
            $set: { status: "production", updatedAt: new Date() },
          },
        );
      }
      return projects.updateOne(
        { _id: project._id },
        {
          $set: {
            "frames.$[frame].status": "queued",
            "frames.$[frame].submittedAt": submittedAt,
            "frames.$[frame].stillQuote": clipStillQuote(project, target.clipNumber),
            ...(spendKey ? { "frames.$[frame].spendKey": spendKey } : {}),
            "frames.$[frame].prompt": prompt,
            status: "production",
            updatedAt: new Date(),
            ...(useStored ? { "frames.$[frame].promptEdited": true } : {}),
          },
          $unset: {
            "frames.$[frame].error": "",
            "frames.$[frame].blobUrl": "",
            "frames.$[frame].outputUrl": "",
            "frames.$[frame].mergedUrl": "",
            "frames.$[frame].mergedSceneUrl": "",
            "frames.$[frame].mergedPlateUrl": "",
            "frames.$[frame].mergedAt": "",
            ...(spendKey ? {} : { "frames.$[frame].spendKey": "" }),
            ...(useStored ? {} : { "frames.$[frame].promptEdited": "" }),
          },
        },
        {
          arrayFilters: [
            { "frame.clipNumber": target.clipNumber, "frame.position": target.position },
          ],
        },
      );
    }),
  );
  await insertFrameJobs(project, ready, deferred, { startsFollowFirstClip });
  // Do not reconcile here: enqueue should return after the jobs are written.
  // Cron / webhook / poll call syncProjectFromJobs once the provider moves.
  return { deferred };
}

// Queue every clip's start + end in one frames write and one jobs insert.
// Ends without a start file are parked (`awaits: "start"`) until it lands.
export async function enqueueClipFrameJobs(project: Project, clipNumbers: number[], spendKey?: string) {
  if (clipNumbers.length === 0) return { deferred: [] as FrameTarget[] };
  const frames = withInheritedTalkingHeadStarts(
    await framesWithClipsReady(project, clipNumbers),
    project.skillSlug,
  );
  // Chained starts are copied from the previous end, never submitted. Talking-head
  // draws every start, and an end only on the last clip.
  const targets: FrameTarget[] = clipNumbers.flatMap((clipNumber) => {
    const clipProj = resolveClipProject(project, clipNumber);
    return (
      clipDrawsNoEndStill(project, clipNumber) ? (["start"] as const) : (["start", "end"] as const)
    )
      .filter((position) => !isInheritedTalkingHeadStart(clipProj.skillSlug, clipNumber, position))
      .map((position) => ({ clipNumber, position }));
  });
  const startsFollowFirstClip = targets.every((target) =>
    isTalkingHeadSkill(resolveClipProject(project, target.clipNumber).skillSlug),
  );
  const { ready, deferred } = planFrameSubmissions(targets, frames, {
    startsFollowFirstClip,
  });
  const jobs = await generationJobsCollection();
  const projects = await videosCollection();
  for (const frame of frames) {
    if (!clipNumbers.includes(frame.clipNumber)) continue;
    frame.stillQuote = clipStillQuote(project, frame.clipNumber);
    if (spendKey) frame.spendKey = spendKey;
    else delete frame.spendKey;
  }
  const clipIndices = clipNumbers.map((clipNumber) => clipNumber - 1);
  const removableVideoClips = clipNumbers.filter((clipNumber) => {
    const existing = project.clips.find((clip) => clip.clipNumber === clipNumber);
    return existing && existing.status !== "queued" && existing.status !== "in_progress";
  });
  const [oldFrameJobs, oldVideoJobs] = await Promise.all([
    jobs.find({ projectId: project._id, kind: "frame", clipIndex: { $in: clipIndices } }).toArray(),
    removableVideoClips.length > 0
      ? jobs
          .find({
            projectId: project._id,
            kind: "video",
            clipIndex: { $in: removableVideoClips.map((clipNumber) => clipNumber - 1) },
          })
          .toArray()
      : Promise.resolve([]),
  ]);
  const oldUrls = [
    ...collectFrameBlobUrls(
      project.frames,
      clipNumbers.map((clipNumber) => ({ clipNumber })),
      oldFrameJobs,
    ),
    ...collectClipVideoBlobUrls(project, removableVideoClips, oldVideoJobs),
  ];

  await projects.updateOne(
    { _id: project._id },
    {
      $set: { frames, status: "production", updatedAt: new Date() },
      ...(removableVideoClips.length > 0
        ? {
            $pull: { clips: { clipNumber: { $in: removableVideoClips } } },
            $unset: {
              reelUrl: "",
              reelStatus: "",
              reelFingerprint: "",
              reelError: "",
              reelStep: "",
              reelAttempts: "",
              finalUrl: "",
              finalStatus: "",
              finalFingerprint: "",
              finalError: "",
              finalQueuedAt: "",
            },
          }
        : {}),
    },
  );
  await Promise.all([
    jobs.deleteMany({
      projectId: project._id,
      kind: "frame",
      clipIndex: { $in: clipIndices },
    }),
    removableVideoClips.length > 0
      ? jobs.deleteMany({
          projectId: project._id,
          kind: "video",
          clipIndex: { $in: removableVideoClips.map((clipNumber) => clipNumber - 1) },
        })
      : Promise.resolve(),
    deleteExplainerBlobUrls(oldUrls),
  ]);
  await insertFrameJobs(project, ready, deferred, { startsFollowFirstClip });
  return { deferred };
}

// Recovery after a partial submit: frames go out one at a time, so the first
// may have a live job while the second threw. A frame submitted by THIS attempt
// belongs to reconciliation (it completes, or fails and refunds itself); a frame
// without one would sit `queued` forever with nothing to move it. `since` is the
// moment the attempt started, so a redo's leftover job from the previous attempt
// never masks a lost charge. Returns the count the caller must refund.
// `strict` keeps `exclude` as-is: for a single-frame redo the other position
// was never part of this attempt, so it must not be failed with the start.
export async function failUnsubmittedFrames(
  projectId: ObjectId,
  clipNumber: number,
  error: string,
  since: Date,
  exclude: FramePosition[] = [],
  options: { strict?: boolean } = {},
): Promise<number> {
  const jobs = await generationJobsCollection();
  const projects = await videosCollection();
  const frameJobs = await jobs
    .find({ projectId, kind: "frame", clipIndex: clipNumber - 1 })
    .toArray();
  const missed = options.strict
    ? unsubmittedPositions(frameJobs, since, exclude)
    : positionsToFail(frameJobs, since, exclude);

  for (const position of missed) {
    await projects.updateOne(
      { _id: projectId },
      {
        $set: {
          "frames.$[frame].status": "failed",
          "frames.$[frame].error": error,
          updatedAt: new Date(),
        },
      },
      // Only a frame this attempt flipped to `queued`; if the frames write
      // itself failed the old row (maybe completed) must stay untouched.
      {
        arrayFilters: [
          { "frame.clipNumber": clipNumber, "frame.position": position, "frame.status": "queued" },
        ],
      },
    );
  }

  return missed.length;
}

// Single-frame convenience wrapper.
export async function regenerateFrame(
  project: Project,
  clipNumber: number,
  position: FramePosition,
  revision?: FrameRevision,
  options?: { useStoredPrompt?: boolean; spendKey?: string },
) {
  await regenerateFrames(project, [
    { clipNumber, position, revision, useStoredPrompt: options?.useStoredPrompt },
  ], options?.spendKey);
}

// ---------- video clips ----------

// Send one clip video from its two keyframes. No job write.
export async function sendClipVideo(
  project: Project,
  clipNumber: number,
  prompt: PhaseBPrompt,
): Promise<Sent> {
  // Resolve per-clip director, style, cast, and voice overrides before submitting the video.
  project = resolveClipProject(project, clipNumber);
  if (gpuFeaturesClosed() && (usesStoryRef2Va(project.skillSlug) || usesSimpleRef2Va(project))) {
    throw new PermanentJobError(GPU_FEATURES_CLOSED_ERROR);
  }
  // Swap and Teleport already have an OpenJutsu job. This sender must not turn that clip into Hailuo.
  if (
    storyboardClipVideoEngine({
      skillSlug: project.skillSlug,
      videoEngine: project.videoEngine,
      hookStrategy: project.phaseA?.hookStrategy,
    }) === "standalone-engine"
  ) {
    throw new Error("這段是 Scro Swap 或 Teleport，由 Vast ref2va 渲染");
  }
  // Cinematic realistic whiteboard sends the start image only. An old end file stays unused.
  // Seated talking-head sends the start still plus the ElevenLabs mp3 to HeyGen Avatar IV (up to 120s).
  const skill = await loadSkill(project);
  const clipRow = project.phaseA?.clips.find((clip) => clip.clipNumber === clipNumber);
  const editorialInterviewBroll =
    (isEditorialInterviewSkill(skill.slug) ||
      isTalkingBrollSkill(skill.slug) ||
      Boolean(skill.behavior && skill.behavior.speechMode === "lip-sync" && !skill.behavior.audioFirstLipSync)) &&
    /b[-_ ]?roll/i.test(clipRow?.narrativeJob || "");
  // HeyGen Avatar IV is a single-speaker head-puppet model and is ONLY used for talking-head-director.
  const audioFirstTalkingHead = usesHeyGenAvatarIvForSkill(skill.slug);
  const startOnly = clipSkipsEndStill(project) || audioFirstTalkingHead;
  const merged = usesTalkingHeadSubtitleOverlay({
    skillSlug: project.skillSlug,
    styleId: project.styleId,
  });
  // Other talking skills: clip N runs from its own start still to clip N+1's start still.
  const endFromNextStart = !audioFirstTalkingHead && clipEndIsNextStart(project, clipNumber);
  const { start, end } = videoKeyframeUrls(project.frames, clipNumber, { merged, endFromNextStart });
  if (!start || (!startOnly && !end)) {
    throw new Error(
      merged ? "字幕還沒疊上畫格，無法產片" : "這段的起點或終點畫格還沒有檔案，無法產片",
    );
  }
  const endUrlForVideo = startOnly ? undefined : end;
  // Talking-head locks must match the director's (possibly customised) performance slots.
  const talkingShot = talkingShotForSkill(skill.slug);
  const performance = talkingShot ? resolvePerformance(skill, talkingShot, "en") : undefined;
  const spokenLine = clipRow?.englishVo;
  const subtitlePrompt = prompt.prompt;
  // Stored prompts skip Phase B, so the realistic light lock is added here at send time.
  const clipStyleId = resolveClipStyleId(project, clipNumber) ?? project.styleId;
  const style = await loadRenderableStyle({
    styleId: clipStyleId,
    ownerClerkUserId: project.clerkUserId,
  }).catch(() => null);
  const selfShot = isSelfShotCreatorSkill(project.skillSlug);
  const usesLipSync = skillUsesOnScreenLipSync(project.skillSlug) && !editorialInterviewBroll;
  const narratorOnly = !usesLipSync && !isSilentOutfitSkill(project.skillSlug);
  const motionPrompt =
    isRealisticStyle(style) && !isDiagramExplainerSkill(project.skillSlug)
      ? lockRealisticVideoLight(subtitlePrompt, { selfShot, narratorOnly })
      : subtitlePrompt;
  const currentCast = await withCurrentCharacterVoices(project.cast);
  let videoPrompt = withCantonesePronunciation(
    lockDialogueSpeech(
      motionPrompt,
      editorialInterviewBroll ? "cartoon-explainer-video-director" : project.skillSlug,
      spokenLine,
      currentCast?.map((member) => member.name),
      performance,
      {
        voiceGender: project.voiceGender,
        speakers: currentCast,
      },
    ),
    project.language,
    spokenLine,
  );

  // Talking-head sends this mp3 into HeyGen Avatar IV. Story sends it into MiniMax H3 ref2va.
  // Other voiced directors keep the ElevenLabs track and mux it after the video returns.
  const directUploadedVoUrl =
    clipRow?.uploadedVoUrl || (clipNumber === 1 ? project.uploadedVoUrl : undefined);
  const claim = project.clips.find((item) => item.clipNumber === clipNumber);

  let referenceAudioUrl: string | undefined = directUploadedVoUrl;
  const hasSpokenLine = Boolean(spokenLine?.trim() && !isSilentSpokenLine(spokenLine));
  const voiceId =
    !directUploadedVoUrl &&
    project.narrationEnabled !== false &&
    hasSpokenLine &&
    !isSilentOutfitSkill(project.skillSlug)
      ? resolveVoiceSwapId({ ...project, cast: currentCast, spokenLine }) ||
        voiceSwapVoiceId(currentCast, project.language) ||
        narratorVoiceId(project.language, project.voiceGender)
      : null;
  const voOnsetSeconds = usesLipSync && !audioFirstTalkingHead ? DEFAULT_SPEECH_ONSET_SECONDS : 0;
  // Off-screen overruns are covered by local last-frame padding after generation.
  const durationSeconds = billedVideoSeconds(claim?.durationSeconds ?? prompt.durationSeconds,
    audioFirstTalkingHead ? TALKING_HEAD_MAX_SECONDS : MAX_VIDEO_SECONDS);
  if (audioFirstTalkingHead !== (project.skillSlug === TALKING_HEAD_SKILL_SLUG)) {
    throw new PermanentJobError("導演與報價不符，請重新產片");
  }

  const story = usesStoryRef2Va(project.skillSlug);
  if (directUploadedVoUrl && (audioFirstTalkingHead || story)) {
    if (!isBrandAssetUrl(directUploadedVoUrl, project.clerkUserId, blobStoreHost(process.env.BLOB_READ_WRITE_TOKEN))) {
      throw new PermanentJobError("請重新上傳旁白音訊");
    }
    const upload = await fetchBuffer(directUploadedVoUrl, "旁白", 30_000);
    const fitted = await fitQuotedAudio(upload, durationSeconds, audioFirstTalkingHead);
    if (fitted !== upload) {
      referenceAudioUrl = await persistBuffer(fitted,
        `explainer/${project._id.toHexString()}/vo/clip-${clipNumber}-${Date.now()}.mp3`, "audio/mpeg");
    }
    const avatarIvPrompt = heyGenAvatarIvMotionPrompt(project.talkingHeadPoseId, {
      spokenScript: spokenLine,
      directorMotionNote: clipRow?.motionCamera,
      motionPrompt: clipRow?.motionPrompt,
      language: project.language,
    });
    const projects = await videosCollection();
    await projects.updateOne(
      { _id: project._id },
      {
        $set: {
          "clips.$[clip].prompt": audioFirstTalkingHead ? avatarIvPrompt : videoPrompt,
          "clips.$[clip].voUrl": referenceAudioUrl,
          "clips.$[clip].voOnsetSeconds": 0,
          ...(durationSeconds !== prompt.durationSeconds
            ? { "clips.$[clip].durationSeconds": durationSeconds }
            : {}),
          updatedAt: new Date(),
        },
      },
      { arrayFilters: [{ "clip.clipNumber": clipNumber }] },
    );
  } else if (voiceId && hasSpokenLine && spokenLine?.trim() && isElevenLabsConfigured()) {
    try {
      const synthesized = await synthesizeSpeechWithTimestamps(voiceId, spokenLine, {
        conversational: audioFirstTalkingHead,
        // Explainer and other off-screen narrators stay one speaker across clips.
        lockedSpeaker: !audioFirstTalkingHead && !usesLipSync,
        language: project.language,
      });
      let audio = synthesized.audio;
      const alignment = synthesized.alignment;
      // Diagram explainers speak faster than the raw ElevenLabs take.
      if (isDiagramExplainerSkill(project.skillSlug) && !audioFirstTalkingHead && !usesLipSync) {
        try {
          audio = await speedNarrationMp3(audio, EXPLAINER_NARRATION_TEMPO);
        } catch (tempoError) {
          console.error("[higgsfield] explainer narration tempo failed; keeping the original take", {
            projectId: project._id.toHexString(),
            clipNumber,
            tempoError,
          });
        }
      }
      if (audioFirstTalkingHead || story) {
        audio = await fitQuotedAudio(audio, durationSeconds, audioFirstTalkingHead);
      } else if (usesLipSync) {
        videoPrompt = withTimedLipSyncPrompt(videoPrompt, alignment, {
          onsetSeconds: voOnsetSeconds,
          clipDurationSeconds: prompt.durationSeconds,
        });
      }
      const preGeneratedVoUrl = await persistBuffer(
        audio,
        `explainer/${project._id.toHexString()}/vo/clip-${clipNumber}-${Date.now()}.mp3`,
        "audio/mpeg",
      );
      referenceAudioUrl = preGeneratedVoUrl;
      const avatarIvPrompt = heyGenAvatarIvMotionPrompt(project.talkingHeadPoseId, {
        spokenScript: spokenLine,
        directorMotionNote: clipRow?.motionCamera,
        motionPrompt: clipRow?.motionPrompt,
        language: project.language,
      });
      const projects = await videosCollection();
      await projects.updateOne(
        { _id: project._id },
        {
          $set: {
            "clips.$[clip].prompt": audioFirstTalkingHead
              ? avatarIvPrompt
              : videoPrompt,
            "clips.$[clip].voUrl": preGeneratedVoUrl,
            "clips.$[clip].voOnsetSeconds": voOnsetSeconds,
            ...(durationSeconds !== prompt.durationSeconds
              ? { "clips.$[clip].durationSeconds": durationSeconds }
              : {}),
            updatedAt: new Date(),
          },
        },
        { arrayFilters: [{ "clip.clipNumber": clipNumber }] },
      );
    } catch (error) {
      if (audioFirstTalkingHead || story) throw error;
      console.error("[higgsfield] pre-video ElevenLabs with-timestamps failed; continuing", {
        projectId: project._id.toHexString(),
        clipNumber,
        error,
      });
    }
  }

  if (audioFirstTalkingHead) {
    if (!referenceAudioUrl || (!spokenLine?.trim() && !directUploadedVoUrl)) {
      throw new Error("坐定對嘴需要角色語音同呢句對白");
    }
    const avatarIvPrompt = heyGenAvatarIvMotionPrompt(project.talkingHeadPoseId, {
      spokenScript: spokenLine,
      directorMotionNote: clipRow?.motionCamera,
      motionPrompt: clipRow?.motionPrompt,
      language: project.language,
    });
    const submitted = await submitClipVideo({
      model: OPENROUTER_HEYGEN_AVATAR_IV_VIDEO_MODEL,
      prompt: avatarIvPrompt,
      motionPrompt: clipRow?.motionPrompt || avatarIvPrompt,
      expressiveness: clipRow?.expressiveness || "low",
      language: project.language,
      spokenScript: spokenLine,
      aspectRatio: project.aspectRatio,
      durationSeconds,
      startImageUrl: start,
      audioUrl: referenceAudioUrl,
      styleId: clipStyleId,
      style,
    });
    return toSent(OPENROUTER_HEYGEN_AVATAR_IV_VIDEO_MODEL, submitted);
  }

  const targetModel = clipVideoModel(style ?? clipStyleId, project.skillSlug);
  const clipRefs = resolveClipExtendReferences(project, clipNumber);
  // Story: the latest still is both keyframes. The character still and ElevenLabs VO are references.
  if (usesStoryRef2Va(project.skillSlug)) {
    if (hasSpokenLine && !referenceAudioUrl) {
      throw new Error("這段對白還沒有語音，無法用參考音訊產片");
    }
    const characterImageUrl = clipRefs.characterImageUrls.find((url) => url.startsWith("https://"));
    const submitted = await submitComfyStoryboardClipVideo({
      prompt: [
        videoPrompt,
        "Use this still as both the first frame and the last frame.",
        referenceAudioUrl
          ? "Natural lip sync matching the reference audio. The speaker says only that dialogue."
          : "No dialogue. Lips stay closed.",
      ]
        .filter(Boolean)
        .join(" "),
      aspectRatio: project.aspectRatio,
      durationSeconds,
      startImageUrl: start,
      endImageUrl: start,
      pinSameFrameAsLast: true,
      characterImageUrl,
      referenceAudioUrl,
      skillSlug: project.skillSlug,
    });
    return toSent(COMFY_H3_REF2VA_VIDEO_MODEL, submitted);
  }
  // Simple keeps first frame, last frame, and extra stills in one Vast ref2va request.
  if (usesSimpleRef2Va(project)) {
    const endForSimple = end && end !== start ? end : undefined;
    const assignedIds = clipRow?.referenceImageIds;
    const referenceImages = (project.referenceImages || []).filter((image) =>
      assignedIds?.length ? assignedIds.includes(image.id) : true,
    );
    const stills = simpleRef2VaReferences({
      characterImageUrls: clipRefs.characterImageUrls,
      referenceImages,
      startImageUrl: start,
      endImageUrl: endForSimple,
    });
    const referenceVideoUrl = clipRow?.referenceVideoUrl || project.referenceVideoUrl;
    const referenceAudioUrl = clipRow?.referenceAudioUrl || project.referenceAudioUrl;
    const submitted = await submitComfyStoryboardClipVideo({
      prompt: [
        videoPrompt,
        referenceVideoUrl ? "Follow the reference video for camera path and body motion." : "",
        referenceAudioUrl
          ? "Natural lip sync matching the reference audio track."
          : "Strictly no lip-sync. Lips stay closed.",
      ]
        .filter(Boolean)
        .join(" "),
      aspectRatio: project.aspectRatio,
      durationSeconds,
      startImageUrl: start,
      endImageUrl: endForSimple,
      referenceImageUrls: stills.map((item) => item.url),
      referenceImageNotes: stills.map((item) => item.note),
      referenceVideoUrl,
      referenceAudioUrl,
      skillSlug: project.skillSlug,
    });
    return toSent(COMFY_H3_REF2VA_VIDEO_MODEL, submitted);
  }
  const submitted = await submitClipVideo({
    model: targetModel,
    skillSlug: project.skillSlug,
    prompt: videoPrompt,
    aspectRatio: project.aspectRatio,
    durationSeconds,
    startImageUrl: start,
    endImageUrl: endUrlForVideo,
    characterImageUrl: clipRefs.characterImageUrls[0],
    sceneImageUrl: clipRefs.sceneImageUrl,
    styleId: clipStyleId,
    style,
    videoQualityTier: project.videoQualityTier,
  });
  return toSent(targetModel, submitted);
}

// Bridge video finished. Keep the clip in progress and submit the mouth pass.
async function advanceTalkingHeadBridge(job: GenerationJob, project: Project, bridgeUrl: string) {
  const jobs = await generationJobsCollection();
  const now = new Date();
  const claimed = await jobs.findOneAndUpdate(
    {
      _id: job._id,
      requestId: job.requestId,
      talkingHeadStage: "bridge",
      status: { $in: ["queued", "in_progress"] },
    },
    {
      $set: {
        status: "submitting" as const,
        lockedUntil: new Date(now.getTime() + SUBMIT_LOCK_MS),
        updatedAt: now,
      },
    },
  );
  if (!claimed) return;

  const clipNumber = job.clipIndex + 1;
  const clip = project.clips.find((item) => item.clipNumber === clipNumber);
  const spokenLine = project.phaseA?.clips
    .find((item) => item.clipNumber === clipNumber)
    ?.englishVo?.trim();
  try {
    if (!clip?.voUrl || !spokenLine) {
      throw new Error("坐定對嘴缺少對白或語音，無法接上口型");
    }
    const bridgeBlob = await persistMedia(
      bridgeUrl,
      `explainer/${project._id.toHexString()}/clips/bridge-${job.requestId}.mp4`,
      {
        transform: (buffer) => stripVideoAudio(buffer).catch(() => buffer),
      },
    );
    const submitted = await submitTalkingHeadFollowVideo({
      prompt: talkingHeadFollowPrompt(spokenLine, project.language),
      videoUrl: bridgeBlob,
      audioUrl: clip.voUrl,
      durationSeconds: clip.durationSeconds,
      aspectRatio: project.aspectRatio,
    });
    const saved = await jobs.updateOne(
      {
        _id: job._id,
        requestId: job.requestId,
        status: "submitting",
        talkingHeadStage: "bridge",
      },
      {
        $set: {
          requestId: submitted.request_id,
          statusUrl: submitted.status_url,
          status: "queued" as const,
          talkingHeadStage: "follow" as const,
          bridgeVideoUrl: bridgeBlob,
          model: MINIMAX_H3_REFERENCE_MODEL,
          submittedAt: new Date(),
          updatedAt: new Date(),
        },
        $unset: { outputUrl: "", blobUrl: "", error: "", lockedUntil: "" },
      },
    );
    if (saved.matchedCount !== 1) {
      console.error("[higgsfield] talking-head follow lost the job claim", {
        requestId: submitted.request_id,
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "對嘴第二段提交失敗";
    const failed = await claimFailure(job._id, message, "failed", {
      status: "submitting",
      requestId: job.requestId,
    });
    if (failed) {
      await refundClaimedFailure(job, project, message);
      await syncProjectFromJobs(project._id);
    }
  }
}

// ---------- status sync ----------

function providerError(payload: unknown) {
  if (!payload || typeof payload !== "object") return undefined;
  const error = (payload as { error?: unknown }).error;
  if (typeof error === "string" && error) return error;
  const message = (payload as { message?: unknown }).message;
  return typeof message === "string" && message ? message : undefined;
}

// Sync providers (AliCloud edit) return a file on submit. Persist it now so
// the poller is not required for that job.
export async function persistImmediateSubmit(sent: Sent) {
  // `Sent` keeps the provider's `images` / `video` keys, which is all this reads.
  const outputUrl = mediaUrlFromResponse(sent);
  if (sent.status === "completed" && outputUrl) {
    await applyJobStatus({ requestId: sent.requestId, status: "completed", outputUrl });
  }
}

export async function applyJobStatus(input: {
  requestId: string;
  status: string;
  outputUrl?: string;
  error?: string;
}) {
  const jobs = await generationJobsCollection();
  const job = await jobs.findOne({ requestId: input.requestId });
  if (!job) return;

  const reported = input.status as GenerationStatus;
  let outputUrl = input.outputUrl;
  let errorMessage = input.error;
  let status = settleProviderStatus(reported, outputUrl);

  // Use the provider's reported status, not the settled one: completed-without-a-
  // file is rewritten to in_progress, but that is exactly when we must refetch.
  const statusUrl = job.statusUrl;
  const needsRefetch =
    Boolean(statusUrl) &&
    (((reported === "completed" || reported === "nsfw") && !outputUrl) ||
      ((reported === "failed" || reported === "nsfw") && !errorMessage));
  if (statusUrl && needsRefetch) {
    try {
      const remote = await fetchHiggsfieldStatus(statusUrl);
      outputUrl = mediaUrlFromResponse(remote) || outputUrl;
      status = settleProviderStatus(remote.status as GenerationStatus, outputUrl);
      const remoteError = providerError(remote);
      if (remoteError) errorMessage = remoteError;
    } catch (error) {
      console.error("[higgsfield] status refetch failed", {
        requestId: input.requestId,
        error,
      });
    }
  }

  const nowFailed = status === "failed" || status === "nsfw";
  // Prefer a clear user-facing reason; raw "nsfw" is not actionable in the UI.
  if (nowFailed) {
    errorMessage = userFacingJobError(status, errorMessage);
  }
  // Avoid storing multi-megabyte data: URLs from sync image APIs in MongoDB job rows.
  const storedJobOutputUrl = outputUrl?.startsWith("data:") ? undefined : outputUrl;

  if (isSelfSyncingJobKind(job.kind)) {
    await dispatchSelfSyncingJobStatus({
      job: job as GenerationJob & { kind: typeof job.kind },
      status,
      outputUrl,
      errorMessage: nowFailed ? errorMessage : undefined,
    });
    await jobs.updateOne(
      { _id: job._id },
      nowFailed
        ? {
            $set: {
              status,
              outputUrl: storedJobOutputUrl,
              error: errorMessage || status,
              updatedAt: new Date(),
            },
          }
        : {
            $set: { status, outputUrl: storedJobOutputUrl, updatedAt: new Date() },
            $unset: { error: "" },
          },
    );
    if (status === "completed" && outputUrl) {
      scheduleGenerationFinishedEmail(job._id);
    }
    return;
  }

  if (isVideoLockJobKind(job.kind)) {
    await syncVideoLockJob(job, status, outputUrl);
    const lockUpdate = nowFailed
      ? {
          $set: {
            status,
            outputUrl: storedJobOutputUrl,
            error: errorMessage || status,
            updatedAt: new Date(),
          },
        }
      : {
          $set: { status, outputUrl: storedJobOutputUrl, updatedAt: new Date() },
          $unset: { error: "" as const },
        };
    const claimedLockFailure = nowFailed
      ? Boolean(
          await jobs.findOneAndUpdate(
            { _id: job._id, status: { $nin: ["failed", "nsfw"] } },
            lockUpdate,
          ),
        )
      : false;
    if (!claimedLockFailure) await jobs.updateOne({ _id: job._id }, lockUpdate);
    if (claimedLockFailure && job.projectId) {
      const lockProject = await (await videosCollection()).findOne({ _id: job.projectId });
      if (lockProject && !lockProject.skipBilling) {
        await refundCreditUsd(lockProject.clerkUserId, FRAME_COST_USD);
      }
    }
    if (status === "completed" && outputUrl) {
      scheduleGenerationFinishedEmail(job._id);
    }
    return;
  }

  if (!job.projectId) return;
  const projectId = job.projectId;
  const projects = await videosCollection();
  const project = await projects.findOne({ _id: projectId });
  if (project) await hydrateStyles();
  // Resolve per-clip context for frame and video jobs so style, voice swap, lip-sync, and grading match the clip's own overrides.
  const clipProject =
    project && (job.kind === "video" || job.kind === "frame") && job.clipIndex >= 0
      ? resolveClipProject(project, job.clipIndex + 1)
      : project;

  // Seated talking-head: the first MiniMax file only connects the stills.
  // The mouth pass replaces this job's provider id before the clip is saved.
  if (
    clipProject &&
    job.kind === "video" &&
    job.talkingHeadStage === "bridge" &&
    status === "completed" &&
    outputUrl
  ) {
    await advanceTalkingHeadBridge(job, clipProject, outputUrl);
    return;
  }

  let blobUrl = job.blobUrl;
  // Persist successful files only. NSFW is a rejection even if a URL sneaks through.
  if (outputUrl && status === "completed") {
    const folder =
      job.kind === "still" ? "stills" : job.kind === "frame" ? "frames" : "clips";
    const renderableStyle = clipProject
      ? await loadRenderableStyle({
          styleId: clipProject.styleId,
          ownerClerkUserId: clipProject.clerkUserId,
        })
      : undefined;
    // Every generated video clip across all directors/styles gets OpenJutsu Fix Colours (H3 Soft). Stills are stored as returned.
    const applyFilmGrade = true;
    const canvasColor =
      renderableStyle && (job.kind === "still" || job.kind === "frame")
        ? renderableStyle.canvasColor
        : undefined;
    const clipRowForJob =
      clipProject && job.kind === "video"
        ? clipProject.phaseA?.clips.find((clip) => clip.clipNumber === job.clipIndex + 1)
        : undefined;
    const spokenLine = clipRowForJob?.englishVo;
    const hasSpokenLineForJob = Boolean(spokenLine?.trim() && !isSilentSpokenLine(spokenLine));
    const voiceId =
      clipProject &&
      job.kind === "video" &&
      clipProject.narrationEnabled !== false &&
      hasSpokenLineForJob &&
      !isSilentOutfitSkill(clipProject.skillSlug)
        ? resolveVoiceSwapId({
            ...clipProject,
            spokenLine,
            cast: await withCurrentCharacterVoices(clipProject.cast),
          }) || narratorVoiceId(clipProject.language, clipProject.voiceGender)
        : null;
    const editorialInterviewBrollJob = Boolean(
      clipProject &&
        (isEditorialInterviewSkill(clipProject.skillSlug) || isTalkingBrollSkill(clipProject.skillSlug)) &&
        /b[-_ ]?roll/i.test(clipRowForJob?.narrativeJob || ""),
    );
    const storedClip =
      clipProject && job.kind === "video"
        ? clipProject.clips.find((clip) => clip.clipNumber === job.clipIndex + 1)
        : undefined;
    const usesLipSync = Boolean(
      clipProject && skillUsesOnScreenLipSync(clipProject.skillSlug) && !editorialInterviewBrollJob,
    );
    const audioFirstTalkingHead =
      job.model === OPENROUTER_HEYGEN_AVATAR_IV_VIDEO_MODEL ||
      Boolean(
        clipProject &&
          job.kind === "video" &&
          clipProject.skillSlug === TALKING_HEAD_SKILL_SLUG &&
          !job.talkingHeadStage,
      );
    const swapVoice = (buffer: Buffer) =>
      voiceId && !audioFirstTalkingHead && hasSpokenLineForJob
        ? swapClipVoice(buffer, voiceId, {
            text: spokenLine,
            voUrl: storedClip?.voUrl,
            onsetSeconds: storedClip?.voOnsetSeconds,
            lipSync: usesLipSync,
            expandVideoToVo: Boolean(
              clipProject &&
                (isDualBeatSkill(clipProject.skillSlug) ||
                  editorialInterviewBrollJob ||
                  clipProject.skillSlug === "story-short-director"),
            ),
          }).catch((error: unknown) => {
            console.error("[higgsfield] voice swap failed; keeping clip audio", {
              requestId: job.requestId,
              error,
            });
            return buffer;
          })
        : Promise.resolve(buffer);
    // Voiced clips (both on-screen lip-sync and off-screen narration) lose leading
    // and trailing dead air here, after the voice is muxed and before any film grade.
    const hasSpokenAudio =
      usesLipSync ||
      Boolean(
        voiceId &&
          clipProject?.narrationEnabled !== false &&
          spokenLine &&
          !isSilentSpokenLine(spokenLine),
      );
    const smoothSilence = (buffer: Buffer) =>
      hasSpokenAudio
        ? trimClipSmoothSilence(buffer).catch((error: unknown) => {
            console.error("[higgsfield] smooth silence trim failed; keeping clip bytes", {
              requestId: job.requestId,
              error,
            });
            return buffer;
          })
        : Promise.resolve(buffer);
    const transformVideo =
      job.kind === "video" && (voiceId || applyFilmGrade || usesLipSync)
        ? async (buffer: Buffer) => {
            const voiced = await swapVoice(buffer);
            const silenced = await smoothSilence(voiced);
            if (!applyFilmGrade) return silenced;
            if (audioFirstTalkingHead) {
              return gradeTalkingHeadSensorTextureBuffer(silenced, {
                handheldSelfie: project?.talkingHeadPoseId === "handheld-selfie",
              }).catch((error: unknown) => {
                console.error(
                  "[higgsfield] talking-head sensor grain failed; keeping clip bytes",
                  { requestId: job.requestId, error },
                );
                return silenced;
              });
            }
            return gradeRealisticVideoBuffer(silenced).catch((error: unknown) => {
              console.error(
                "[higgsfield] realistic video grade failed; keeping clip bytes",
                { requestId: job.requestId, error },
              );
              return silenced;
            });
          }
        : undefined;
    const transformImage =
      job.kind === "frame" || (job.kind === "still" && canvasColor)
        ? async (buffer: Buffer) => {
            const unboxed =
              job.kind === "frame"
                ? await stripLetterboxBars(buffer).catch(() => buffer)
                : buffer;
            if (!canvasColor) return unboxed;
            return flattenToCanvas(unboxed, canvasColor).catch(
              (error: unknown) => {
                // Keep the original bytes rather than failing the job, but
                // leave a trace so a broken flatten is not invisible.
                console.error(
                  "[higgsfield] flatten failed; persisting original bytes",
                  { requestId: job.requestId, error },
                );
                return unboxed;
              },
            );
          }
        : undefined;
    const transformOptions = transformVideo
      ? { transform: transformVideo }
      : transformImage
        ? { transform: transformImage }
        : undefined;
    blobUrl = await persistMedia(
      outputUrl,
      `explainer/${projectId.toHexString()}/${folder}/${job.requestId ?? job._id.toHexString()}`,
      transformOptions,
    );
  }

  const set = {
    status,
    outputUrl: outputUrl?.startsWith("data:") ? blobUrl : outputUrl,
    blobUrl,
    updatedAt: new Date(),
  };
  // `$set: { error: undefined }` would store null; clear the field instead.
  const failureDetail = errorMessage || status;
  const update = nowFailed
    ? { $set: { ...set, error: failureDetail } }
    : { $set: set, $unset: { error: "" as const } };

  // The webhook and the poller can deliver the same failure concurrently, so
  // the flip to failed is an atomic claim: `findOneAndUpdate` only matches for
  // the caller that finds the job still unfailed, and only that one refunds.
  const claimedFailure = nowFailed
    ? Boolean(
        await jobs.findOneAndUpdate(
          { _id: job._id, status: { $nin: ["failed", "nsfw"] } },
          update,
        ),
      )
    : false;
  // Lost the claim (or not a failure at all): the fields still have to land.
  if (!claimedFailure) await jobs.updateOne({ _id: job._id }, update);

  // Each frame is FRAME_COST_USD; a clip video returns what it was charged. Hand it back once,
  // the moment this caller is the one that marked the job failed.
  if (project && claimedFailure) {
    await refundClaimedFailure(job, project, errorMessage || status);
  }

  await syncProjectFromJobs(projectId);

  // Last clip video just landed: draw Explainer on-screen text into that file, then queue 成片合成.
  if (job.kind === "video" && status === "completed" && (blobUrl || outputUrl)) {
    const { triggerExplainerAutoOnScreenText } = await import("@/service/director/auto-onscreen-text");
    await triggerExplainerAutoOnScreenText(projectId).catch((err) => {
      console.error("[auto-onscreen-text] trigger failed", { projectId, err });
    });
    await queueReelIfReady(projectId);
  }

  // Start finished first so the end still can lock to those pixels.
  if (
    job.kind === "frame" &&
    job.framePosition === "start" &&
    status === "completed" &&
    (blobUrl || outputUrl)
  ) {
    await submitDeferredEndIfNeeded(projectId, job.clipIndex + 1);
    // Talking-head later starts lock to Clip 1's start.
    if (job.clipIndex === 0) await submitStartsAwaitingFirstStart(projectId);
  }

  // Previous end landed, so the next clip's start can use it as the place reference.
  if (
    job.kind === "frame" &&
    job.framePosition === "end" &&
    status === "completed" &&
    (blobUrl || outputUrl)
  ) {
    await submitDeferredNextStartIfNeeded(projectId, job.clipIndex + 1);
  }

  if (status === "completed" && (blobUrl || outputUrl)) {
    scheduleGenerationFinishedEmail(job._id);
  }
}

// Deferred frames can belong to a different debit than the job that failed.
async function refundFrame(project: Project, clipNumber: number, position?: FramePosition) {
  const frame = project.frames?.find((row) => row.clipNumber === clipNumber && row.position === position);
  await refundCreditUsd(project.clerkUserId, frameRefundUsd(project, clipNumber, position), frame?.spendKey);
}

// Call only after winning the atomic flip to failed: refunds the job's credit
// and releases a deferred end whose start just failed.
export async function refundClaimedFailure(
  job: Pick<GenerationJob, "kind" | "framePosition" | "clipIndex">,
  project: Project,
  error: string,
) {
  if (!project.skipBilling) {
    if (job.kind === "frame") await refundFrame(project, job.clipIndex + 1, job.framePosition);
    if (isVideoLockJobKind(job.kind)) {
      await refundCreditUsd(project.clerkUserId, FRAME_COST_USD);
    }
    if (job.kind === "video") {
      const clip = project.clips.find((item) => item.clipNumber === job.clipIndex + 1);
      await refundCreditUsd(project.clerkUserId, chargedClipUsd(clip), clip?.spendKey);
    }
  }
  if (job.kind === "frame" && job.framePosition === "start") {
    await failDeferredEndIfNeeded(project._id, job.clipIndex + 1, error);
    if (job.clipIndex === 0) await failStartsAwaitingFirstStart(project._id, error);
  }
  if (job.kind === "frame" && job.framePosition === "end") {
    await failDeferredNextStartIfNeeded(project._id, job.clipIndex + 1, error);
  }
}

// Start failed before the end job existed: fail the waiting end and refund it.
export async function failDeferredEndIfNeeded(
  projectId: ObjectId,
  clipNumber: number,
  error: string,
) {
  const projects = await videosCollection();
  const jobs = await generationJobsCollection();
  const project = await projects.findOne({ _id: projectId });
  if (!project) return;
  const end = project.frames?.find(
    (frame) => frame.clipNumber === clipNumber && frame.position === "end",
  );
  // Waiting end may be queued with no job yet. Fail anything that has not
  // already started or finished.
  if (!end || end.status === "completed" || end.status === "in_progress") return;

  const claimedAt = end.submittedAt ? Date.parse(end.submittedAt) : NaN;
  const existing = await jobs.findOne({
    projectId,
    kind: "frame",
    clipIndex: clipNumber - 1,
    framePosition: "end",
  });
  if (
    existing &&
    (Number.isNaN(claimedAt) || existing.createdAt.getTime() >= claimedAt)
  ) {
    // Parked end (never sent): flip it failed, refund, and let reconcile copy
    // the failure onto the frame. Winning the flip guards the refund.
    if (existing.status === "pending" && existing.awaits === "start") {
      const failed = await claimFailure(existing._id, error, "failed", { awaits: "start" });
      if (failed) {
        if (!project.skipBilling) await refundFrame(project, clipNumber, "end");
        await syncProjectFromJobs(projectId);
      }
      return;
    }
    // A live job for THIS claim means reconciliation owns it.
    return;
  }

  const claimed = await projects.findOneAndUpdate(
    {
      _id: projectId,
      frames: {
        $elemMatch: { clipNumber, position: "end", status: "queued" },
      },
    },
    {
      $set: {
        "frames.$.status": "failed",
        "frames.$.error": userFacingJobError("failed", error),
        updatedAt: new Date(),
      },
    },
  );
  if (claimed && !project.skipBilling) await refundFrame(project, clipNumber, "end");
}

// After this clip's start file lands, send the waiting end still. sendFrame
// attaches that start image as the composition lock.
export async function submitDeferredEndIfNeeded(
  projectId: ObjectId,
  clipNumber: number,
  options: { resync?: boolean } = {},
) {
  const projects = await videosCollection();
  const jobs = await generationJobsCollection();
  const project = await projects.findOne({ _id: projectId });
  if (!project) return;
  const clipProj = resolveClipProject(project, clipNumber);

  let end = project.frames?.find(
    (frame) => frame.clipNumber === clipNumber && frame.position === "end",
  );
  if (!end && !clipDrawsNoEndStill(project, clipNumber)) {
    const style = await loadRenderableStyle({
      styleId: clipProj.styleId,
      ownerClerkUserId: project.clerkUserId,
    });
    const canvasProject = await withWrittenCanvas(clipProj);
    const { prompt } = frameSubmitPlan(canvasProject, clipNumber, "end", undefined, style);
    const newEnd = {
      clipNumber,
      position: "end" as const,
      status: "queued" as const,
      submittedAt: new Date().toISOString(),
      prompt,
    };
    await projects.updateOne(
      { _id: projectId },
      { $push: { frames: newEnd }, $set: { updatedAt: new Date() } },
    );
    end = newEnd;
  }
  if (!end || end.status === "completed" || end.status === "in_progress") return;

  const claimedAt = end.submittedAt ? Date.parse(end.submittedAt) : NaN;
  const existing = await jobs.findOne({
    projectId,
    kind: "frame",
    clipIndex: clipNumber - 1,
    framePosition: "end",
  });
  const startUrl = clipKeyframeUrls(project.frames, clipNumber).start;
  if (
    existing &&
    (Number.isNaN(claimedAt) || existing.createdAt.getTime() >= claimedAt)
  ) {
    // Parked end from the click: make it claimable and send it now. The
    // sender rebuilds the prompt, so only the schedule changes here.
    if (existing.status === "pending" && existing.awaits === "start" && startUrl) {
      const released = await jobs.updateOne(
        { _id: existing._id, status: "pending", awaits: "start" },
        { $set: { nextAttemptAt: new Date(), updatedAt: new Date() }, $unset: { awaits: "" } },
      );
      if (released.modifiedCount > 0) kickJob(existing._id);
    }
    return;
  }

  if (!startUrl) return;

  const submittedAt = new Date().toISOString();
  await jobs.deleteMany({
    projectId,
    kind: "frame",
    clipIndex: clipNumber - 1,
    framePosition: "end",
  });
  const style = await loadRenderableStyle({
    styleId: clipProj.styleId,
    ownerClerkUserId: project.clerkUserId,
  });
  const canvasProject = await withWrittenCanvas(clipProj);
  const { prompt } = frameSubmitPlan(canvasProject, clipNumber, "end", end.revision, style);
  // Frame first so the job's `createdAt` is never older than `submittedAt`.
  await projects.updateOne(
    { _id: projectId },
    {
      $set: {
        "frames.$[frame].status": "queued",
        "frames.$[frame].submittedAt": submittedAt,
        "frames.$[frame].prompt": prompt,
        updatedAt: new Date(),
      },
      $unset: { "frames.$[frame].error": "" },
    },
    { arrayFilters: [{ "frame.clipNumber": clipNumber, "frame.position": "end" }] },
  );
  try {
    await insertFrameJobs(project, [{ clipNumber, position: "end" }], []);
  } catch (error) {
    // No job owns the queued end: fail and refund it here. Not rethrown, so the
    // start's completion (applyJobStatus) still finishes.
    console.error("[frames] deferred end enqueue failed", { projectId, clipNumber, error });
    await failDeferredEndIfNeeded(
      projectId,
      clipNumber,
      error instanceof Error ? error.message : "分鏡圖排程失敗",
    );
  }
  if (options.resync !== false) await syncProjectFromJobs(projectId);
}

// After the previous clip's end file lands, send the next clip's waiting start.
export async function submitDeferredNextStartIfNeeded(projectId: ObjectId, clipNumber: number) {
  const nextClip = clipNumber + 1;
  const jobs = await generationJobsCollection();
  const projects = await videosCollection();
  const endUrl = clipKeyframeUrls(
    (await projects.findOne({ _id: projectId }))?.frames,
    clipNumber,
  ).end;
  if (!endUrl) return;
  const existing = await jobs.findOne({
    projectId,
    kind: "frame",
    clipIndex: nextClip - 1,
    framePosition: "start",
  });
  if (existing?.status === "pending" && existing.awaits === "prev-end") {
    const released = await jobs.updateOne(
      { _id: existing._id, status: "pending", awaits: "prev-end" },
      { $set: { nextAttemptAt: new Date(), updatedAt: new Date() }, $unset: { awaits: "" } },
    );
    if (released.modifiedCount > 0) kickJob(existing._id);
  }
}

// Clip 1's start landed: send every talking-head start parked on it.
export async function submitStartsAwaitingFirstStart(projectId: ObjectId) {
  const jobs = await generationJobsCollection();
  const projects = await videosCollection();
  const project = await projects.findOne({ _id: projectId });
  if (!clipKeyframeUrls(project?.frames, 1).start) return;
  const waiting = await jobs
    .find({ projectId, kind: "frame", framePosition: "start", status: "pending", awaits: "first-start" })
    .toArray();
  for (const job of waiting) {
    const released = await jobs.updateOne(
      { _id: job._id, status: "pending", awaits: "first-start" },
      { $set: { nextAttemptAt: new Date(), updatedAt: new Date() }, $unset: { awaits: "" } },
    );
    if (released.modifiedCount > 0) kickJob(job._id);
  }
}

// Clip 1's start failed: fail and refund every start parked on it.
export async function failStartsAwaitingFirstStart(projectId: ObjectId, error: string) {
  const jobs = await generationJobsCollection();
  const projects = await videosCollection();
  const project = await projects.findOne({ _id: projectId });
  if (!project) return;
  const waiting = await jobs
    .find({ projectId, kind: "frame", framePosition: "start", status: "pending", awaits: "first-start" })
    .toArray();
  let failedAny = false;
  for (const job of waiting) {
    const failed = await claimFailure(job._id, error, "failed", { awaits: "first-start" });
    if (!failed) continue;
    failedAny = true;
    if (!project.skipBilling) await refundFrame(project, job.clipIndex + 1, "start");
    // The last clip's end was parked on this start.
    await failDeferredEndIfNeeded(projectId, job.clipIndex + 1, error);
  }
  if (failedAny) await syncProjectFromJobs(projectId);
}

// Previous end failed: the next start was waiting on it, so fail and refund that still.
export async function failDeferredNextStartIfNeeded(
  projectId: ObjectId,
  clipNumber: number,
  error: string,
) {
  const nextClip = clipNumber + 1;
  const jobs = await generationJobsCollection();
  const projects = await videosCollection();
  const project = await projects.findOne({ _id: projectId });
  if (!project) return;
  const existing = await jobs.findOne({
    projectId,
    kind: "frame",
    clipIndex: nextClip - 1,
    framePosition: "start",
  });
  if (existing?.status === "pending" && existing.awaits === "prev-end") {
    const failed = await claimFailure(existing._id, error, "failed", { awaits: "prev-end" });
    if (failed) {
      if (!project.skipBilling) await refundFrame(project, nextClip, "start");
      await syncProjectFromJobs(projectId);
    }
  }
}

const ORPHAN_CLIP_ERROR = "影片沒有送出，USD Credit 已退回，請再試一次";

// Reconcile attempts before giving up on a busy project; the next sync
// (webhook, cron or poll) picks up whatever this one could not land.
const SYNC_ATTEMPTS = 3;

// Reconcile every clip from its newest jobs, regardless of project status.
export async function syncProjectFromJobs(projectId: ObjectId) {
  for (let attempt = 1; attempt <= SYNC_ATTEMPTS; attempt += 1) {
    const outcome = await syncProjectOnce(projectId);
    if (outcome === "missing") return;
    if (outcome === "written") break;
    if (attempt === SYNC_ATTEMPTS) {
      console.warn("[sync] project kept changing; sync skipped", { projectId });
    }
  }

  await inheritTalkingHeadStarts(projectId);
  // Burn the subtitle onto finished stills before any clip video is queued.
  await mergeReadySubtitleFrames(projectId);

  // "產生全部影片" waits here until both stills for a clip have files.
  const { queueAutoClipVideos } = await import("@/service/clip/auto-video");
  await queueAutoClipVideos(projectId);
}

// Copy each finished talking-head end still onto the next clip's start, then
// let that clip's end still generate against the copied file.
async function inheritTalkingHeadStarts(projectId: ObjectId) {
  const projects = await videosCollection();
  const project = await projects.findOne({ _id: projectId });
  if (!project || !chainsClipStarts(project.skillSlug)) return;
  const frames = project.frames || [];
  const copied = withInheritedTalkingHeadStarts(frames, project.skillSlug);
  for (const frame of copied) {
    if (!isInheritedTalkingHeadStart(project.skillSlug, frame.clipNumber, frame.position)) continue;
    const current = frames.find(
      (item) => item.clipNumber === frame.clipNumber && item.position === "start",
    );
    if (!current || (current.status === "completed" && mediaSrc(current) === mediaSrc(frame))) {
      continue;
    }
    if (frame.status !== "completed" || !mediaSrc(frame)) continue;
    await projects.updateOne(
      { _id: projectId },
      {
        $set: {
          "frames.$[frame].status": "completed",
          "frames.$[frame].blobUrl": frame.blobUrl,
          "frames.$[frame].outputUrl": frame.outputUrl,
          "frames.$[frame].submittedAt": frame.submittedAt,
          updatedAt: new Date(),
        },
        $unset: {
          "frames.$[frame].error": "",
          // The copied file is clean. This clip's own plate is burned on next.
          "frames.$[frame].mergedUrl": "",
          "frames.$[frame].mergedSceneUrl": "",
          "frames.$[frame].mergedPlateUrl": "",
          "frames.$[frame].mergedAt": "",
        },
      },
      { arrayFilters: [{ "frame.clipNumber": frame.clipNumber, "frame.position": "start" }] },
    );
    await submitDeferredEndIfNeeded(projectId, frame.clipNumber, { resync: false });
  }
}

// One read-reconcile-write pass. The write is fenced on the `updatedAt` it
// read, so a concurrent writer's newer frames/clips are never replaced by this
// snapshot (e.g. a frame just failed and refunded going back to `queued`).
async function syncProjectOnce(projectId: ObjectId): Promise<"written" | "conflict" | "missing"> {
  const projects = await videosCollection();
  const jobs = await generationJobsCollection();
  const project = await projects.findOne({ _id: projectId });
  if (!project) return "missing";

  const allJobs = await jobs.find({ projectId }).toArray();
  // A deferred end stays `queued` with no job when its start fails before
  // submit. Release those so the redraw button is not stuck on "產生中".
  const orphans = orphanQueuedFrames(
    project.frames || [],
    allJobs,
    Date.now(),
    STUCK_CLAIM_MS,
  );
  for (const orphan of orphans) {
    if (isInheritedTalkingHeadStart(project.skillSlug, orphan.clipNumber, orphan.position)) {
      const prevEnd = project.frames?.find(
        (item) => item.clipNumber === orphan.clipNumber - 1 && item.position === "end",
      );
      // Waiting on the previous end is not a lost job, and it was not charged.
      if (prevEnd?.status !== "failed") continue;
      await projects.updateOne(
        {
          _id: projectId,
          frames: {
            $elemMatch: {
              clipNumber: orphan.clipNumber,
              position: "start",
              status: "queued",
            },
          },
        },
        {
          $set: {
            "frames.$.status": "failed",
            "frames.$.error": prevEnd.error || "上一段結尾圖失敗，起始圖無法沿用",
            updatedAt: new Date(),
          },
        },
      );
      continue;
    }
    const frame = project.frames?.find(
      (item) => item.clipNumber === orphan.clipNumber && item.position === orphan.position,
    );
    const start = project.frames?.find(
      (item) => item.clipNumber === orphan.clipNumber && item.position === "start",
    );
    const error =
      orphan.position === "end" && start?.status === "failed" && start.error
        ? start.error
        : "分鏡圖沒有送出，請再試一次";
    // Fenced on the claim so a re-queue since the read is never failed.
    const claimed = await projects.findOneAndUpdate(
      {
        _id: projectId,
        frames: {
          $elemMatch: {
            clipNumber: orphan.clipNumber,
            position: orphan.position,
            status: "queued",
            submittedAt: frame?.submittedAt,
          },
        },
      },
      {
        $set: {
          "frames.$.status": "failed",
          "frames.$.error": error,
          updatedAt: new Date(),
        },
      },
    );
    if (claimed && !project.skipBilling) await refundFrame(project, orphan.clipNumber, orphan.position);
  }
  // A charged clip video whose job never got inserted (or was lost) has nothing
  // to send or settle it. Fenced on the claim so a newer attempt is never failed.
  const orphanClips = orphanQueuedClips(project.clips || [], allJobs, Date.now(), STUCK_CLAIM_MS);
  for (const orphan of orphanClips) {
    const claimed = await projects.findOneAndUpdate(
      {
        _id: projectId,
        clips: {
          $elemMatch: {
            clipNumber: orphan.clipNumber,
            status: "queued",
            submittedAt: orphan.submittedAt,
          },
        },
      },
      {
        $set: {
          "clips.$.status": "failed",
          "clips.$.error": ORPHAN_CLIP_ERROR,
          updatedAt: new Date(),
        },
      },
    );
    if (claimed && !project.skipBilling) {
      const clip = project.clips.find((item) => item.clipNumber === orphan.clipNumber);
      await refundCreditUsd(project.clerkUserId, chargedClipUsd(clip), clip?.spendKey);
    }
  }
  const current =
    orphans.length || orphanClips.length
      ? await projects.findOne({ _id: projectId })
      : project;
  if (!current) return "missing";
  const still = allJobs
    .filter((job) => job.kind === "still")
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];

  const set: Partial<Pick<Project, "characterStillUrl" | "stillError">> = {};
  const stillUrl = still?.blobUrl || still?.outputUrl;
  if (still?.status === "completed" && stillUrl && !current.characterStillUrl) {
    set.characterStillUrl = stillUrl;
  } else if (
    still &&
    (still.status === "failed" || still.status === "nsfw") &&
    !current.characterStillUrl
  ) {
    set.stillError = "角色定裝圖產生失敗，下次產生畫格時會自動重試";
  }

  const frames = reconcileFrames(current.frames || [], allJobs);
  const clips = keepOnScreenPaintOnClips(
    reconcileClips(current.clips, allJobs),
    allJobs,
    current.onscreenTexts,
  );
  const next = { ...current, ...set, frames, clips };

  // Strictly newer than what was read, so a same-millisecond write still
  // invalidates every other snapshot of that version.
  const readAt = current.updatedAt?.getTime() ?? 0;
  const written = await projects.updateOne(
    { _id: projectId, updatedAt: current.updatedAt ?? null },
    {
      $set: {
        ...set,
        frames,
        clips,
        status: nextProjectStatus(next),
        updatedAt: new Date(Math.max(Date.now(), readAt + 1)),
      },
    },
  );
  // The character still just landed: queue scene images for this new video.
  if (written.matchedCount > 0 && set.characterStillUrl) {
    const { enqueueSceneImagesForNewVideo } = await import("@/service/clip/enqueue-scene-images");
    await enqueueSceneImagesForNewVideo(projectId).catch((error) => {
      console.error("[frames] auto enqueue after still failed", { projectId, error });
    });
  }
  return written.matchedCount > 0 ? "written" : "conflict";
}

export async function refreshProjectJobs(projectId: ObjectId) {
  const jobs = await generationJobsCollection();
  const candidates = await jobs
    .find({
      projectId,
      status: { $in: ["queued", "in_progress", "processing" as GenerationStatus, "completed"] },
    })
    .toArray();
  const pending = candidates.filter(jobNeedsRefresh);

  // Fetch statuses in parallel, then apply sequentially so the project
  // sync never races itself.
  const results = await Promise.all(
    pending.map(async (job) => {
      const { statusUrl, requestId } = job;
      if (!statusUrl || !requestId) return null;
      try {
        return { job, requestId, status: await fetchHiggsfieldStatus(statusUrl) };
      } catch (error) {
        await jobs.updateOne(
          { _id: job._id },
          {
            $set: {
              error: error instanceof Error ? error.message : "status failed",
              updatedAt: new Date(),
            },
          },
        );
        return null;
      }
    }),
  );

  for (const result of results) {
    if (!result) continue;
    await applyJobStatus({
      requestId: result.requestId,
      status: result.status.status,
      outputUrl: mediaUrlFromResponse(result.status),
      error: providerError(result.status),
    });
  }

  await syncProjectFromJobs(projectId);
  const { enqueueSceneImagesForNewVideo } = await import("@/service/clip/enqueue-scene-images");
  await enqueueSceneImagesForNewVideo(projectId).catch((error) => {
    console.error("[frames] auto enqueue on refresh failed", { projectId, error });
  });
}

export type { GenerationJob };
