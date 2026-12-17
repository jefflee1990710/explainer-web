import { mediaSrc } from "@/util/media-src";
import { normalizeProjectStatus } from "@/service/project-status";
import {
  billedVideoSeconds,
  MAX_VIDEO_SECONDS,
  TALKING_HEAD_MAX_VIDEO_SECONDS,
  MIN_VIDEO_SECONDS,
  directorStillQuote,
  talkingHeadVideoCostUsd,
  videoCostUsd,
} from "@/service/credit-costs";
import { usesSimpleRef2Va, usesStoryRef2Va } from "@/service/comfy/simple-ref2va";
import { resolveClipProject } from "@/service/clip/clip-context";
import { inheritsPreviousEnd } from "@/service/director/clip-continuity";
import { TALKING_HEAD_SKILL_SLUG, talkingHeadFramesCost } from "@/service/director/talking-head";
import {
  clipDrawsNoEndStill,
  clipEndIsNextStart,
  clipSkipsEndStill,
} from "@/service/director/steady-stills";
import { videoEndFrame } from "@/service/higgsfield/clip-keyframes";
import { resolveVoiceSwapId } from "@/service/voice/voice-swap-target";
import type {
  ClipFrame,
  LegacyProjectStatus,
  ProjectClip,
  ProjectStatus,
  StoryboardRow,
  VideoQualityTier,
  VoLanguage,
} from "@/model/project";

// Where one clip is in production. Derived, never stored.
export type ClipStage =
  | "no_frames"          // 待畫格
  | "frames_generating"  // 畫格中
  | "frames_failed"      // 有畫格失敗（USD Credit 已退）
  | "frames_ready"       // 兩張畫格完成，可產片
  | "video_generating"   // 產片中
  | "video_failed"       // 影片失敗（USD Credit 已退）
  | "video_ready";       // 影片完成

// queued = claimed / waiting on the provider; running = the model is working.
export type ClipWait = "queued" | "running";

export type ClipState = {
  clipNumber: number;
  stage: ClipStage;
  // Media generated before the latest text edit / frame redo.
  stale: { frames: boolean; video: boolean };
  wait?: ClipWait;
  // USD credit cost of this clip's video, from its storyboard duration.
  videoCost?: number;
  // The video job is still pending in our queue, so the user may cancel it.
  videoUnsent?: boolean;
  // USD credit cost to draw this clip's stills. Talking-head draws only the start, plus the end on the last clip.
  frameCost?: number;
};

// Minimal shape so both the Mongo `Project` and `PublicVideo` fit.
export type ClipStageSource = {
  status: ProjectStatus | LegacyProjectStatus;
  skillSlug?: string;
  styleId?: string;
  styleIds?: string[];
  uploadedVoUrl?: string;
  uploadedVoDurationSeconds?: number;
  videoQualityTier?: VideoQualityTier;
  videoEngine?: string;
  phaseA?: {
    hookStrategy?: string;
    characterLock?: string;
    clips: Array<
      Partial<StoryboardRow> & { clipNumber: number; durationSeconds?: number; editedAt?: string }
    >;
  };
  frames?: ClipFrame[];
  clips: ProjectClip[];
  language?: VoLanguage;
  // Only `voiceSample` is read, to price the voice swap.
  cast?: Array<{ voiceSample?: { elevenVoiceId?: string } | null }>;
  objectSheetItems?: Array<{ name: string; notes: string }>;
  objectSheetUrl?: string;
  objectSheetError?: string;
  backgroundPlates?: Array<{ setId: string; clipNumbers: number[]; url?: string }>;
  backgroundPlateError?: string;
  clipAppends?: Array<{ status: string }>;
  onscreenTexts?: Array<{
    status: string;
    blobUrl?: string;
    outputUrl?: string;
    inpaintedVideoUrl?: string;
  }>;
};

const IN_FLIGHT = new Set<string>(["queued", "in_progress"]);

type MediaItem = { status: string; blobUrl?: string; outputUrl?: string };

// Completed without a stored file is not done: the webhook fired early and the
// poller still has to fetch the URL. Treat it as in flight so the UI keeps polling.
function isInFlight(item?: MediaItem) {
  if (!item) return false;
  if (IN_FLIGHT.has(item.status)) return true;
  return item.status === "completed" && !mediaSrc(item);
}

function isCompleted(item?: MediaItem) {
  return Boolean(item && item.status === "completed" && mediaSrc(item));
}

// Persist copies the provider file to Blob after the job flips completed.
// Keep polling until blobUrl exists so the tile can swap off a flaky CDN URL.
function needsPersist(item?: MediaItem) {
  return Boolean(item && item.status === "completed" && !item.blobUrl);
}

// A finished draw lives on the clip video (`inpaintedVideoUrl`), not as a sticker file.
function onscreenTextStillWorking(item: {
  status: string;
  blobUrl?: string;
  outputUrl?: string;
  inpaintedVideoUrl?: string;
}) {
  if (item.status === "completed" && item.inpaintedVideoUrl) return false;
  return isInFlight(item) || needsPersist(item);
}

// ISO strings compare lexicographically; missing values never count as later.
function isLater(a?: string, b?: string) {
  return Boolean(a && b && a > b);
}

// Single-frame redraws and bulk plans share the same clip overrides and style rotation.
export function clipStillQuote(project: Pick<ClipStageSource, "skillSlug" | "styleId" | "styleIds" | "phaseA">, clipNumber: number) {
  const styles = project.styleIds;
  const styleId = styles?.length ? styles[(clipNumber - 1) % styles.length] : project.styleId;
  const clip = resolveClipProject({ ...project, styleId }, clipNumber);
  return directorStillQuote(clip.skillSlug, clip.styleId);
}

export function frameRefundUsd(project: ClipStageSource, clipNumber: number, position?: ClipFrame["position"]) {
  const frame = project.frames?.find((f) => f.clipNumber === clipNumber && f.position === position);
  return frame?.stillQuote?.chargedUsd ?? clipStillQuote(project, clipNumber).chargedUsd;
}

// One still when the clip draws no end of its own; otherwise the talking-head pair rule.
export function clipFrameCost(
  project: {
    skillSlug?: string;
    styleId?: string;
    phaseA?: { clips: Array<Partial<StoryboardRow> & { clipNumber: number }> };
  },
  clipNumber: number,
) {
  const clipProj = resolveClipProject(project, clipNumber);
  if (clipDrawsNoEndStill(project, clipNumber)) return clipStillQuote(project, clipNumber).chargedUsd;
  return talkingHeadFramesCost(clipProj.skillSlug, clipNumber);
}

// Avatar IV follows the audio. Use the matching upload only, never another clip's duration.
export function clipVideoQuote(project: ClipStageSource, clipNumber: number) {
  const clip = resolveClipProject(project, clipNumber);
  const row = project.phaseA?.clips.find((item) => item.clipNumber === clipNumber);
  const avatar = clip.skillSlug === TALKING_HEAD_SKILL_SLUG;
  const uploaded = row?.uploadedVoUrl ? row.uploadedVoDurationSeconds
    : clipNumber === 1 && project.uploadedVoUrl ? project.uploadedVoDurationSeconds : undefined;
  const seconds = avatar && uploaded && Number.isFinite(uploaded) && uploaded > 0
    ? Math.ceil(uploaded) : row?.durationSeconds ?? MIN_VIDEO_SECONDS;
  // Single-shot H3 clamps its latent frame count to ten seconds. One-take uses a chain.
  const singleH3 = usesStoryRef2Va(clip.skillSlug) ||
    (usesSimpleRef2Va(project) && clip.skillSlug !== "one-take-director");
  const durationSeconds = billedVideoSeconds(seconds,
    avatar ? TALKING_HEAD_MAX_VIDEO_SECONDS : singleH3 ? 10 : MAX_VIDEO_SECONDS);
  const chargedUsd = avatar ? talkingHeadVideoCostUsd(durationSeconds)
    : videoCostUsd(durationSeconds, clip.styleId, Boolean(resolveVoiceSwapId(clip)), undefined, clip.videoQualityTier);
  return { durationSeconds, chargedUsd, avatar };
}

export function clipStateFor(project: ClipStageSource, clipNumber: number): ClipState {
  // Resolve clip-level director, style, cast, and language overrides for this clip.
  const clipProj = resolveClipProject(project, clipNumber);
  const row = project.phaseA?.clips.find((item) => item.clipNumber === clipNumber);
  const start = project.frames?.find(
    (item) => item.clipNumber === clipNumber && item.position === "start",
  );
  // Talking-head clips before the last land on the next clip's start still.
  const endFromNextStart = clipEndIsNextStart(project, clipNumber);
  // An old end file is ignored: this clip is ready once the start image exists.
  const end = clipSkipsEndStill(clipProj)
    ? undefined
    : videoEndFrame(project.frames, clipNumber, endFromNextStart);
  const clip = project.clips.find((item) => item.clipNumber === clipNumber);
  const frames = [start, end].filter((item): item is ClipFrame => Boolean(item));

  // A chained start is a copy of the previous end. Its old timestamp must not
  // keep this clip on "redraw frames" after the end still has been redrawn.
  // The next clip's start is that clip's own still, so it never marks these frames stale.
  const drawnFrames = frames.filter(
    (frame) =>
      !inheritsPreviousEnd(clipProj.skillSlug, clipNumber, frame.position) &&
      !(endFromNextStart && frame === end),
  );
  const stale = {
    frames: drawnFrames.some((frame) => isLater(row?.editedAt, frame.submittedAt)),
    video:
      Boolean(clip) &&
      (isLater(row?.editedAt, clip?.submittedAt) ||
        frames.some(
          (frame) =>
            isLater(frame.submittedAt, clip?.submittedAt) ||
            isLater(frame.mergedAt, clip?.submittedAt),
        )),
  };

  // Precedence: active frames > active video > failed frames > finished video
  // > failed video > frames ready > nothing. Frame activity outranks a video
  // so the user can redraw stills while a clip is still in the video queue.
  // A failed next start belongs to that clip; here it only keeps the video waiting.
  let stage: ClipStage;
  if (frames.some((frame) => isInFlight(frame))) stage = "frames_generating";
  else if (isInFlight(clip)) stage = "video_generating";
  else if (drawnFrames.some((frame) => frame.status === "failed")) stage = "frames_failed";
  else if (isCompleted(clip)) stage = "video_ready";
  else if (clip?.status === "failed") stage = "video_failed";
  else if (isCompleted(start) && (clipSkipsEndStill(clipProj) || isCompleted(end))) stage = "frames_ready";
  else stage = "no_frames";

  const waitItems = stage === "video_generating" ? [clip] : stage === "frames_generating" ? frames : [];
  return {
    clipNumber,
    stage,
    stale,
    wait: waitKind(waitItems),
    videoCost: clipVideoQuote(project, clipNumber).chargedUsd,
    frameCost: clipFrameCost(project, clipNumber),
    // Cancel is only offered before the provider has the request.
    videoUnsent: stage === "video_generating" && clip?.status === "queued" && clip.unsent === true,
  };
}

// in_progress (or completed-without-file) means the provider is working.
function waitKind(items: Array<MediaItem | undefined>): ClipWait | undefined {
  const flying = items.filter((item): item is MediaItem => Boolean(item && isInFlight(item)));
  if (flying.length === 0) return undefined;
  if (flying.some((item) => item.status !== "queued")) return "running";
  return "queued";
}

// Frame jobs are independent of a pending video; only an in-flight pair blocks.
export function canQueueFrames(state: ClipState): boolean {
  return state.stage !== "frames_generating";
}

export function clipStatesFor(project: ClipStageSource): ClipState[] {
  return (project.phaseA?.clips || []).map((row) => clipStateFor(project, row.clipNumber));
}

// A queued or in-flight "add clip" write. Failed rows stay on the document for the task list.
export function hasActiveClipAppend(project: { clipAppends?: Array<{ status: string }> }) {
  return (project.clipAppends ?? []).some((job) => job.status === "queued" || job.status === "writing");
}

// Frames, videos, locks, or the storyboard itself. Ignores a queued clip write.
export function isMediaBusy(project: ClipStageSource) {
  if (normalizeProjectStatus(project.status) === "phase_a") return true;
  const objectSheetBusy =
    (project.objectSheetItems?.length ?? 0) > 0 &&
    !project.objectSheetUrl &&
    !project.objectSheetError;
  const backgroundPlatesBusy =
    !project.backgroundPlateError &&
    (project.backgroundPlates || []).some(
      (plate) => plate.clipNumbers.length > 0 && !plate.url,
    );
  if (objectSheetBusy || backgroundPlatesBusy) return true;
  return (
    (project.frames || []).some((frame) => isInFlight(frame) || needsPersist(frame)) ||
    project.clips.some((clip) => isInFlight(clip) || needsPersist(clip)) ||
    (project.onscreenTexts || []).some((item) => onscreenTextStillWorking(item))
  );
}

// Poll while the director writes a new clip, while locks are generating,
// or while any frame/video job is in flight.
export function isProjectBusy(project: ClipStageSource) {
  return isMediaBusy(project) || hasActiveClipAppend(project);
}

// Ready when every storyboard clip is video_ready (not mid frame redraw).
export function isProjectReady(project: ClipStageSource) {
  const states = clipStatesFor(project);
  return states.length > 0 && states.every((state) => state.stage === "video_ready");
}

// First unfinished clip, or clip 1 when every clip is done / missing.
export function defaultSelectedClip(
  states: Array<{ clipNumber: number; stage: ClipStage }>,
): number {
  return states.find((state) => state.stage !== "video_ready")?.clipNumber ?? states[0]?.clipNumber ?? 1;
}

// Header counters: clips with both frames done, clips with a video.
export function productionCounts(project: ClipStageSource) {
  const states = clipStatesFor(project);
  const framesDone = states.filter((state) =>
    ["frames_ready", "video_generating", "video_failed", "video_ready"].includes(state.stage),
  ).length;
  const videosDone = states.filter((state) => state.stage === "video_ready").length;
  return { total: states.length, framesDone, videosDone };
}

export type GenerationTagKind = "scene" | "video";
export type GenerationTagState = "pending" | "busy" | "ready" | "failed";

// One scene-frame pair or clip video, for the project-list tags.
export type GenerationDetailTag = {
  clipNumber: number;
  kind: GenerationTagKind;
  state: GenerationTagState;
};

function mediaBusy(item?: MediaItem) {
  return isInFlight(item) || needsPersist(item);
}

function sceneTagState(frames: ClipFrame[], skipEnd = false): GenerationTagState {
  const relevant = skipEnd ? frames.filter((frame) => frame.position !== "end") : frames;
  if (relevant.some((frame) => mediaBusy(frame))) return "busy";
  const start = relevant.find((frame) => frame.position === "start");
  const end = relevant.find((frame) => frame.position === "end");
  if (isCompleted(start) && (skipEnd || isCompleted(end))) return "ready";
  if (relevant.some((frame) => frame.status === "failed")) return "failed";
  return "pending";
}

function videoTagState(clip?: ProjectClip): GenerationTagState {
  if (mediaBusy(clip)) return "busy";
  if (isCompleted(clip)) return "ready";
  if (clip?.status === "failed") return "failed";
  return "pending";
}

// Furthest outputs on each clip: scene frames, then the clip video.
export function clipGenerationTags(project: ClipStageSource): GenerationDetailTag[] {
  const numbers = new Set<number>();
  for (const row of project.phaseA?.clips || []) numbers.add(row.clipNumber);
  for (const frame of project.frames || []) numbers.add(frame.clipNumber);
  for (const clip of project.clips) numbers.add(clip.clipNumber);

  const tags: GenerationDetailTag[] = [];
  for (const clipNumber of [...numbers].sort((a, b) => a - b)) {
    const frames = (project.frames || []).filter((frame) => frame.clipNumber === clipNumber);
    tags.push({
      clipNumber,
      kind: "scene",
      state: sceneTagState(frames, clipDrawsNoEndStill(project, clipNumber)),
    });
    tags.push({
      clipNumber,
      kind: "video",
      state: videoTagState(project.clips.find((item) => item.clipNumber === clipNumber)),
    });
  }
  return tags;
}

// Every scene image is done, and at least one clip video still needs generating.
export function canGenerateAllVideos(tags: GenerationDetailTag[]) {
  const scenes = tags.filter((tag) => tag.kind === "scene");
  const videos = tags.filter((tag) => tag.kind === "video");
  if (scenes.length === 0 || videos.length === 0) return false;
  if (!scenes.every((tag) => tag.state === "ready")) return false;
  return videos.some((tag) => tag.state === "pending" || tag.state === "failed");
}

export type CardGenerationBadge = "images" | "videos" | "awaiting_video";

// One badge per video card: images in flight win, then videos, then "images done, videos not started".
export function cardGenerationBadge(tags: GenerationDetailTag[]): CardGenerationBadge | null {
  const scenes = tags.filter((tag) => tag.kind === "scene");
  const videos = tags.filter((tag) => tag.kind === "video");
  if (scenes.some((tag) => tag.state === "busy")) return "images";
  if (videos.some((tag) => tag.state === "busy")) return "videos";
  if (scenes.length > 0 && scenes.every((tag) => tag.state === "ready") && videos.some((tag) => tag.state === "pending")) {
    return "awaiting_video";
  }
  return null;
}

export type InFlightCounts = {
  framesQueued: number;
  framesGenerating: number;
  videosQueued: number;
  videosGenerating: number;
};

// Header queue: individual stills and clip videos waiting vs already running.
export function inFlightCounts(project: ClipStageSource): InFlightCounts {
  const counts: InFlightCounts = {
    framesQueued: 0,
    framesGenerating: 0,
    videosQueued: 0,
    videosGenerating: 0,
  };
  for (const frame of project.frames || []) {
    if (!isInFlight(frame)) continue;
    if (frame.status === "queued") counts.framesQueued += 1;
    else counts.framesGenerating += 1;
  }
  for (const item of project.onscreenTexts || []) {
    if (!onscreenTextStillWorking(item)) continue;
    if (item.status === "queued") counts.framesQueued += 1;
    else counts.framesGenerating += 1;
  }
  for (const clip of project.clips) {
    if (!isInFlight(clip)) continue;
    if (clip.status === "queued") counts.videosQueued += 1;
    else counts.videosGenerating += 1;
  }
  return counts;
}
