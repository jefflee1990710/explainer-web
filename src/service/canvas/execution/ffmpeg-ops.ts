// Vast.ai Worker FFmpeg operations for Canvas `ffmpeg:*` nodes.
// Runs via system `ffmpeg` / `ffmpeg-static` (`libx264` or GPU `h264_nvenc`),
// uploads outputs to Vercel Blob, and updates `canvas_jobs` + `canvas_projects`.

import { downloadCanvasMedia } from './ffmpeg-download';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ObjectId } from "mongodb";
import { canvasJobsCollection } from "@/dao";
import type { CanvasJob, CanvasMediaMeta, CanvasNodeData } from "@/model/canvas";
import {
  createDefaultCanvasJobLedgerDeps,
  markJobCompleted,
  markJobFailed,
} from "@/service/canvas/execution/job-ledger";
import { claimRender, fencedWriters, RenderLeaseLost, RENDER_LEASE_MS, type RenderLease } from './ffmpeg-lease';
import { buildVisualArgs } from "./ffmpeg-visual";
import { buildPlaybackArgs } from "./ffmpeg-playback";
import { buildLayoutArgs } from "./ffmpeg-layout";
import { buildVideoCodecArgs } from "@/service/ffmpeg/video-encoder";
import { persistBuffer } from "@/service/higgsfield/persist";
import { applyJutsuColorGradeBuffer, DEFAULT_JUTSU_COLOR_SETTINGS } from "@/service/jutsu/color-grade";
import { ffmpegStderr, runFfmpeg } from "@/service/reel/concat";
import { gradeTalkingHeadSensorTextureBuffer } from "@/service/style/realistic-grade";
import { trimClipSmoothSilence } from "@/service/voice/smooth-silence";
import { buildEditFfmpegArgs, burnSubtitleAss } from "@/service/canvas/execution/ffmpeg-edit";
import {
  buildMoreEditFfmpegArgs,
  exportFileSlug,
  exportFormat,
  textOverlayAss,
} from "@/service/canvas/execution/ffmpeg-edit-more";
import { SEQUENCE_MODEL_ID } from "@/model/canvas-sequence";
import { prepareSequenceRender } from "@/service/canvas/execution/ffmpeg-sequence-prepare";
import {
  atempoChain,
  boolParam,
  clamp,
  intermediateQualityArgs,
  numParam,
  strParam,
} from "@/service/canvas/execution/ffmpeg-params";
import { fusedOutputRef, isFusedOutputRef } from "@/service/canvas/core/chain-fusion";
import { UPSTREAM_FAILED_ERROR } from "@/service/canvas/core/orphan-busy";
import { CONCAT_TRANSITIONS } from "@/service/canvas/catalog/ffmpeg-edit-models";
import { SPLIT_SECOND_HANDLE, extraOutputPathname } from "@/service/canvas/core/extra-outputs";
import { isUsableProbe, mediaMetaFromProbe, parseMediaProbe } from "@/service/canvas/core/media-meta";

export type CanvasFfmpegLocalInputs = {
  videoFiles: string[];
  audioFile?: string;
  imageFile?: string;
  overlayVideoFile?: string;
  overlayHasAudio?: boolean;
  overlayDurationSec?: number;
  subtitleFile?: string;
  hasAudioByVideo: boolean[];
  durationsSec?: number[];
  targetWidth?: number;
  targetHeight?: number;
  // cropdetect result, "w:h:x:y", for the letterbox crop node.
  detectedCrop?: string;
  // Audio Join inputs, in edge order.
  audioFiles?: string[];
  // Length of the single refAudio file, when probed.
  audioDurationSec?: number;
};

export { parseMediaProbe };

// Nodes whose filters need each input's length; an unreadable length fails instead of guessing.
const NEEDS_DURATION = new Set([
  "ffmpeg:concat",
  "ffmpeg:loop",
  "ffmpeg:layout",
  "ffmpeg:keep-ranges",
  "ffmpeg:audio-fade",
  "ffmpeg:fade",
  "ffmpeg:burn-subtitles",
  "ffmpeg:split",
  "ffmpeg:freeze",
  "ffmpeg:audio-mix",
]);

// One FFmpeg run may not hold a worker slot forever.
export const CANVAS_FFMPEG_TIMEOUT_MS = 15 * 60_000;
const PROBE_TIMEOUT_MS = 60_000;

function targetDimsForAspect(aspect: string, resolution = "1080p"): { width: number; height: number } {
  const short = resolution === "720p" ? 720 : resolution === "4k" ? 2160 : 1080;
  const long = Math.round((short * 16) / 9);
  if (aspect === "16:9") return { width: long, height: short };
  if (aspect === "1:1") return { width: short, height: short };
  if (aspect === "4:5") return { width: short, height: Math.round((short * 5) / 4 / 2) * 2 };
  return { width: short, height: long };
}

export { atempoChain };

export function buildCanvasFfmpegArgs(
  modelId: string,
  snapshot: Record<string, unknown>,
  localInputs: CanvasFfmpegLocalInputs,
  outputFile: string,
): string[] {
  const edited =
    buildEditFfmpegArgs(modelId, snapshot, localInputs, outputFile) ??
    buildMoreEditFfmpegArgs(modelId, snapshot, localInputs, outputFile) ??
    buildVisualArgs(modelId, snapshot, localInputs, outputFile) ??
    buildPlaybackArgs(modelId, snapshot, localInputs, outputFile) ??
    buildLayoutArgs(modelId, snapshot, localInputs, outputFile);
  if (edited) return edited;
  const codecArgs = buildVideoCodecArgs({ pixFmt: "yuv420p" });

  if (modelId === "ffmpeg:concat") {
    const n = localInputs.videoFiles.length;
    if (n === 0) throw new Error("FFmpeg Concat 至少需要 1 段輸入影片");
    const picked = strParam(snapshot, "ffmpegTransition", strParam(snapshot, "presetId", "pad-200ms"));
    const transition = (CONCAT_TRANSITIONS as readonly string[]).includes(picked) ? picked : "pad-200ms";
    const xfade = transition !== "pad-200ms" && transition !== "cut";
    const fadeDur = clamp(numParam(snapshot, "ffmpegTransitionSec", 0.35), 0.2, 1.5);
    const shape = strParam(snapshot, "ffmpegAspect", "source");
    const shaped = shape !== "source" ? targetDimsForAspect(shape) : undefined;
    const width = shaped?.width ?? localInputs.targetWidth ?? 1080;
    const height = shaped?.height ?? localInputs.targetHeight ?? 1920;

    const args: string[] = ["-y"];
    for (const file of localInputs.videoFiles) {
      args.push("-i", file);
    }

    const filters: string[] = [];
    const durations = localInputs.videoFiles.map((_, i) => Math.max(0.5, localInputs.durationsSec?.[i] ?? 0));

    for (let i = 0; i < n; i += 1) {
      const padStep =
        transition === "pad-200ms" && i < n - 1
          ? ",tpad=stop_mode=clone:stop_duration=0.2"
          : "";
      filters.push(
        `[${i}:v]setpts=PTS-STARTPTS,scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p${padStep}[v${i}]`,
      );
      if (localInputs.hasAudioByVideo[i]) {
        const audioPad =
          transition === "pad-200ms" && i < n - 1 ? ",apad=pad_dur=0.2" : "";
        filters.push(
          `[${i}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,asetpts=PTS-STARTPTS${audioPad}[a${i}]`,
        );
      } else {
        const dur = durations[i]! + (transition === "pad-200ms" && i < n - 1 ? 0.2 : 0);
        filters.push(`anullsrc=r=44100:cl=stereo:d=${dur.toFixed(3)}[a${i}]`);
      }
    }

    if (xfade && n >= 2) {
      // A transition cannot be longer than half of either clip it joins.
      const span = Math.min(fadeDur, ...durations.map((d) => d / 2));
      let prevV = "v0";
      let prevA = "a0";
      let offset = Math.max(0.1, durations[0]! - span);
      for (let i = 1; i < n; i += 1) {
        const outV = i === n - 1 ? "vout" : `xv${i}`;
        const outA = i === n - 1 ? "aout" : `xa${i}`;
        filters.push(
          `[${prevV}][v${i}]xfade=transition=${transition}:duration=${span.toFixed(3)}:offset=${offset.toFixed(3)}[${outV}]`,
        );
        filters.push(`[${prevA}][a${i}]acrossfade=d=${span.toFixed(3)}[${outA}]`);
        prevV = outV;
        prevA = outA;
        offset += Math.max(0.1, durations[i]! - span);
      }
    } else {
      const pairs = localInputs.videoFiles.map((_, i) => `[v${i}][a${i}]`).join("");
      filters.push(`${pairs}concat=n=${n}:v=1:a=1[vout][aout]`);
    }

    args.push(
      "-filter_complex",
      filters.join(";"),
      "-map",
      "[vout]",
      "-map",
      "[aout]",
      ...codecArgs,
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-movflags",
      "+faststart",
      outputFile,
    );
    return args;
  }

  if (modelId === "ffmpeg:audio-mux") {
    const videoFile = localInputs.videoFiles[0];
    const audioFile = localInputs.audioFile;
    if (!videoFile || !audioFile) {
      throw new Error("FFmpeg Audio Mux 需要輸入影片與音訊");
    }
    const mixMode = strParam(
      snapshot,
      "ffmpegMixMode",
      strParam(snapshot, "presetId", "replace"),
    );
    const gainDb = Math.min(12, Math.max(-24, numParam(snapshot, "ffmpegAudioGainDb", 0)));
    const hasSrcAudio = Boolean(localInputs.hasAudioByVideo[0]);

    if (mixMode === "mix-ducking" && hasSrcAudio) {
      return [
        "-y",
        "-i",
        videoFile,
        "-i",
        audioFile,
        "-filter_complex",
        `[1:a]volume=${gainDb}dB,asplit=2[vo_sc][vo_mix];[0:a][vo_sc]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=250[ducked];[ducked][vo_mix]amix=inputs=2:duration=first:normalize=0[aout]`,
        "-map",
        "0:v:0",
        "-map",
        "[aout]",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-shortest",
        "-movflags",
        "+faststart",
        outputFile,
      ];
    }

    return [
      "-y",
      "-i",
      videoFile,
      "-i",
      audioFile,
      "-filter_complex",
      `[1:a]volume=${gainDb}dB[aout]`,
      "-map",
      "0:v:0",
      "-map",
      "[aout]",
      "-c:v",
      "copy",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-shortest",
      "-movflags",
      "+faststart",
      outputFile,
    ];
  }

  if (modelId === "ffmpeg:trim-speed") {
    const videoFile = localInputs.videoFiles[0];
    if (!videoFile) throw new Error("FFmpeg Trim & Speed 需要輸入影片");
    const startSec = Math.max(0, numParam(snapshot, "ffmpegStartSec", 0));
    const endSec = numParam(snapshot, "ffmpegEndSec", 0);
    const speed = clamp(numParam(snapshot, "ffmpegSpeed", 1), 0.25, 4);
    const reverse = boolParam(snapshot, "ffmpegReverse");
    const hasAudio = Boolean(localInputs.hasAudioByVideo[0]);

    const args: string[] = ["-y"];
    if (startSec > 0) args.push("-ss", String(startSec));
    if (endSec > startSec) args.push("-to", String(endSec));
    args.push("-i", videoFile);

    const videoFilters = [reverse ? "reverse" : "", Math.abs(speed - 1) >= 0.01 ? `setpts=PTS/${speed}` : ""].filter(Boolean);
    const audioFilters = [reverse ? "areverse" : "", Math.abs(speed - 1) >= 0.01 ? atempoChain(speed) : ""].filter(Boolean);
    if (videoFilters.length) args.push("-filter:v", videoFilters.join(","));
    if (hasAudio && audioFilters.length) args.push("-filter:a", audioFilters.join(","));
    if (!hasAudio) args.push("-an");

    args.push(...codecArgs);
    if (hasAudio) args.push("-c:a", "aac", "-b:a", "192k");
    args.push("-movflags", "+faststart", outputFile);
    return args;
  }

  if (modelId === "ffmpeg:transform") {
    const videoFile = localInputs.videoFiles[0];
    if (!videoFile) throw new Error("FFmpeg Transform 需要輸入影片");
    const aspect = strParam(snapshot, "aspectRatio", strParam(snapshot, "presetId", "9:16"));
    const cropMode = strParam(snapshot, "ffmpegCropMode", "center-crop");
    const { width, height } = targetDimsForAspect(aspect, strParam(snapshot, "ffmpegResolution", "1080p"));
    const hasAudio = Boolean(localInputs.hasAudioByVideo[0]);

    const vf =
      cropMode === "fit-pad"
        ? `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`
        : `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`;

    return [
      "-y",
      "-i",
      videoFile,
      "-vf",
      vf,
      ...codecArgs,
      ...(hasAudio ? ["-c:a", "aac", "-b:a", "192k"] : ["-an"]),
      "-movflags",
      "+faststart",
      outputFile,
    ];
  }

  if (modelId === "ffmpeg:extract-audio") {
    const videoFile = localInputs.videoFiles[0];
    if (!videoFile) throw new Error("FFmpeg Extract Audio 需要輸入影片");
    return [
      "-y",
      "-i",
      videoFile,
      "-vn",
      "-acodec",
      "libmp3lame",
      "-b:a",
      "192k",
      outputFile,
    ];
  }

  if (modelId === "ffmpeg:color-grade" || modelId === "ffmpeg:smooth-silence") {
    const videoFile = localInputs.videoFiles[0];
    if (!videoFile) throw new Error("需要輸入影片");
    // Post-only ops: copy here, then the grade / silence trim runs on the output buffer.
    return ["-y", "-i", videoFile, "-c", "copy", outputFile];
  }

  throw new Error(`不支援的 FFmpeg 節點：${modelId}`);
}

type RenderResult = { outcome: 'completed'; outputUrl: string } | { outcome: 'failed'; error: string } | { outcome: 'busy' };

export type ExecuteCanvasFfmpegDeps = {
  claimRender: typeof claimRender;
  findCanvasJob: (jobId: ObjectId) => Promise<CanvasJob | null>;
  downloadToFile: (url: string, dest: string) => Promise<void>;
  probeStderr: (dir: string, fileName: string) => Promise<string>;
  runFfmpeg: (dir: string, args: string[], timeoutMs?: number) => Promise<void>;
  trimSilence: (buffer: Buffer) => Promise<Buffer>;
  applyColorGrade: (buffer: Buffer) => Promise<Buffer>;
  gradeTalkingHead: (buffer: Buffer, options?: { handheldSelfie?: boolean }) => Promise<Buffer>;
  persistBuffer: (buffer: Buffer, pathname: string, contentType: string) => Promise<string>;
  updateCanvasJob: (
    jobId: ObjectId,
    clerkUserId: string,
    update: { $set?: Partial<CanvasJob>; $unset?: Partial<Record<keyof CanvasJob, "" | 1>> },
  ) => Promise<void>;
  updateCanvasNodeState: (params: {
    canvasId: ObjectId;
    clerkUserId: string;
    nodeId: string;
    patch: Partial<CanvasNodeData>;
    expectedJobId?: string;
    thumbnailUrl?: string;
    updatedAt: Date;
  }) => Promise<void>;
  now?: () => Date;
};

function ffmpegOutputFile(modelId: string, snapshot: Record<string, unknown>): {
  file: string;
  kind: "video" | "audio" | "image";
  contentType: string;
  ext: string;
} {
  if (modelId === "ffmpeg:export") {
    const format = exportFormat(snapshot);
    if (format === "gif") return { file: "output.gif", kind: "image", contentType: "image/gif", ext: "gif" };
    if (format === "webm") return { file: "output.webm", kind: "video", contentType: "video/webm", ext: "webm" };
  }
  if (modelId === "ffmpeg:extract-audio" || modelId === "ffmpeg:audio-trim" || modelId === "ffmpeg:audio-concat") {
    return { file: "output.mp3", kind: "audio", contentType: "audio/mpeg", ext: "mp3" };
  }
  if (modelId === "ffmpeg:frame-grab") {
    // Keep existing grabs JPEG unless the next shot needs a lossless frame.
    if (strParam(snapshot, "ffmpegFrameFormat", "jpg") === "png") {
      return { file: "output.png", kind: "image", contentType: "image/png", ext: "png" };
    }
    return { file: "output.jpg", kind: "image", contentType: "image/jpeg", ext: "jpg" };
  }
  return { file: "output.mp4", kind: "video", contentType: "video/mp4", ext: "mp4" };
}

export async function executeCanvasFfmpegJob(
  jobId: ObjectId,
  deps?: Partial<ExecuteCanvasFfmpegDeps>,
): Promise<RenderResult> {
  const defaultLedger = createDefaultCanvasJobLedgerDeps();
  const resolved: ExecuteCanvasFfmpegDeps = {
    claimRender,
    findCanvasJob: async (id) => {
      const col = await canvasJobsCollection();
      return col.findOne({ _id: id });
    },
    downloadToFile: downloadCanvasMedia,
    probeStderr: (dir, fileName) => ffmpegStderr(dir, ["-i", fileName], PROBE_TIMEOUT_MS),
    runFfmpeg: (dir, args, timeoutMs) => runFfmpeg(dir, args, timeoutMs),
    trimSilence: (buffer) => trimClipSmoothSilence(buffer),
    applyColorGrade: (buffer) =>
      applyJutsuColorGradeBuffer(buffer, DEFAULT_JUTSU_COLOR_SETTINGS),
    gradeTalkingHead: (buffer, options) => gradeTalkingHeadSensorTextureBuffer(buffer, options),
    persistBuffer,
    updateCanvasJob: defaultLedger.updateCanvasJob,
    updateCanvasNodeState: defaultLedger.updateCanvasNodeState,
    now: defaultLedger.now,
    ...deps,
  };

  const job = await resolved.findCanvasJob(jobId);
  if (!job) {
    return { outcome: "failed", error: "找不到對應的 Canvas FFmpeg 任務" };
  }

  if (job.provider !== 'ffmpeg' || job.modelId === 'ffmpeg:scene-detect') {
    return { outcome: 'failed', error: '不支援的 FFmpeg 渲染任務' };
  }
  // Followers can only be processed in order through their original head.
  if (job.fusedIntoJobId) {
    if (!ObjectId.isValid(job.fusedIntoJobId)) return { outcome: 'failed', error: UPSTREAM_FAILED_ERROR };
    const head = await resolved.findCanvasJob(new ObjectId(job.fusedIntoJobId));
    if (head?.status === 'queued' || head?.status === 'running') return { outcome: 'busy' };
    if (!head?.fusedJobIds?.includes(jobId.toHexString()) || head.fusedIntoJobId || head.provider !== 'ffmpeg' ||
        !head.canvasId.equals(job.canvasId) || head.clerkUserId !== job.clerkUserId) {
      return { outcome: 'failed', error: UPSTREAM_FAILED_ERROR };
    }
    const result = await executeFusedFfmpegChain(head, resolved);
    if (result.outcome !== 'completed') return result;
    // A follower task must report its own output rather than the head's URL.
    const current = await resolved.findCanvasJob(jobId);
    if (current?.status === 'completed' && current.outputUrl) return { outcome: 'completed', outputUrl: current.outputUrl };
    if (current?.status === 'failed') return { outcome: 'failed', error: current.error || UPSTREAM_FAILED_ERROR };
    return { outcome: 'busy' };
  }
  return executeFusedFfmpegChain(job, resolved);
}

type ProducedFile = ReturnType<typeof ffmpegOutputFile>;

function failCanvasFfmpegJob(job: CanvasJob, message: string, resolved: ExecuteCanvasFfmpegDeps) {
  return markJobFailed(
    job,
    message,
    {
      updateCanvasJob: resolved.updateCanvasJob,
      updateCanvasNodeState: resolved.updateCanvasNodeState,
      now: resolved.now,
    },
    { skipRefund: true, includeCostInPatch: false },
  );
}

// Downloads and probes the inputs, runs FFmpeg in `dir`, and applies any buffer post-step.
// `intermediate` steps only feed the next fused step, so they encode near-lossless.
async function renderCanvasFfmpegStep(
  job: CanvasJob,
  dir: string,
  resolved: ExecuteCanvasFfmpegDeps,
  intermediate: boolean,
): Promise<{ outBuf: Buffer; produced: ProducedFile }> {
  const snapshot = job.inputSnapshot ?? {};
  const produced = ffmpegOutputFile(job.modelId, snapshot);
  let args: string[];
  if (job.modelId === SEQUENCE_MODEL_ID) {
    args = await prepareSequenceRender(dir, snapshot, produced.file, resolved);
  } else {
    const videoUrls = Array.isArray(snapshot.videos)
      ? (snapshot.videos as string[])
      : typeof snapshot.video === "string" && snapshot.video
        ? [snapshot.video]
        : [];
    const audioUrl = typeof snapshot.refAudio === "string" ? snapshot.refAudio : undefined;
    const audioUrls = Array.isArray(snapshot.audios) ? snapshot.audios.map(String) : [];
    const imageUrl = typeof snapshot.image === "string" ? snapshot.image : undefined;
    const overlayVideoUrl = typeof snapshot.overlayVideo === "string" ? snapshot.overlayVideo : undefined;

    const videoFiles: string[] = [];
    const hasAudioByVideo: boolean[] = [];
    const durationsSec: number[] = [];
    let firstWidth: number | undefined;
    let firstHeight: number | undefined;

    for (let i = 0; i < videoUrls.length; i += 1) {
      const name = `in-${i}.mp4`;
      await resolved.downloadToFile(videoUrls[i]!, join(dir, name));
      const probeStr = await resolved.probeStderr(dir, name);
      const probed = parseMediaProbe(probeStr);
      if (probed.durationSec === undefined && NEEDS_DURATION.has(job.modelId)) {
        throw new Error(`無法讀取第 ${i + 1} 段影片的長度，請重新產生或重新上傳`);
      }
      videoFiles.push(name);
      hasAudioByVideo.push(probed.hasAudio);
      durationsSec.push(probed.durationSec ?? 0);
      if (i === 0) {
        firstWidth = probed.width;
        firstHeight = probed.height;
      }
    }

    let audioFile: string | undefined;
    let audioDurationSec: number | undefined;
    if (audioUrl) {
      audioFile = "in-audio.mp3";
      await resolved.downloadToFile(audioUrl, join(dir, audioFile));
      audioDurationSec = parseMediaProbe(await resolved.probeStderr(dir, audioFile).catch(() => "")).durationSec;
    }
    const audioFiles: string[] = [];
    for (let i = 0; i < audioUrls.length; i += 1) {
      const name = `in-audio-${i}.mp3`;
      await resolved.downloadToFile(audioUrls[i]!, join(dir, name));
      audioFiles.push(name);
    }

    let imageFile: string | undefined;
    if (imageUrl) {
      const lower = imageUrl.toLowerCase();
      const ext = lower.includes(".png") ? "png" : lower.includes(".webp") ? "webp" : "jpg";
      imageFile = `in-image.${ext}`;
      await resolved.downloadToFile(imageUrl, join(dir, imageFile));
    }

    let overlayVideoFile: string | undefined;
    let overlayHasAudio: boolean | undefined;
    let overlayDurationSec: number | undefined;
    if (overlayVideoUrl) {
      overlayVideoFile = "overlay.mp4";
      await resolved.downloadToFile(overlayVideoUrl, join(dir, overlayVideoFile));
      const overlayProbe = parseMediaProbe(await resolved.probeStderr(dir, overlayVideoFile).catch(() => ""));
      overlayHasAudio = overlayProbe.hasAudio;
      overlayDurationSec = overlayProbe.durationSec;
    }

    if (job.modelId === "ffmpeg:extract-audio" && !hasAudioByVideo[0]) {
      throw new Error("來源影片沒有音訊軌道，無法抽取音訊");
    }

    let detectedCrop: string | undefined;
    const cropMode = strParam(snapshot, "ffmpegCropMode", strParam(snapshot, "presetId", ""));
    if (job.modelId === "ffmpeg:crop" && cropMode === "letterbox" && videoFiles[0]) {
      const detect = await ffmpegStderr(dir, [
        "-i",
        videoFiles[0],
        "-vf",
        "cropdetect=24:16:0",
        "-f",
        "null",
        "-",
      ], PROBE_TIMEOUT_MS);
      const last = [...detect.matchAll(/crop=(\d+:\d+:\d+:\d+)/g)].at(-1)?.[1];
      const full = firstWidth && firstHeight ? `${firstWidth}:${firstHeight}:0:0` : "";
      if (last && last !== full) detectedCrop = last;
    }

    const localInputs: CanvasFfmpegLocalInputs = {
      videoFiles,
      audioFile,
      imageFile,
      overlayVideoFile,
      overlayHasAudio,
      overlayDurationSec,
      hasAudioByVideo,
      durationsSec,
      targetWidth: firstWidth,
      targetHeight: firstHeight,
      detectedCrop,
      audioFiles,
      audioDurationSec,
    };
    if (job.modelId === "ffmpeg:text") {
      await writeFile(join(dir, "text.ass"), textOverlayAss(snapshot, localInputs), "utf8");
      localInputs.subtitleFile = "text.ass";
    }
    if (job.modelId === "ffmpeg:burn-subtitles") {
      await writeFile(join(dir, "subs.ass"), burnSubtitleAss(snapshot, localInputs), "utf8");
      localInputs.subtitleFile = "subs.ass";
    }

    args = buildCanvasFfmpegArgs(job.modelId, snapshot, localInputs, produced.file);
  }

  await resolved.runFfmpeg(dir, intermediate ? intermediateQualityArgs(args) : args, CANVAS_FFMPEG_TIMEOUT_MS);
  let outBuf: Buffer = await readFile(join(dir, produced.file));

  if (job.modelId === "ffmpeg:trim-speed" && boolParam(snapshot, "ffmpegTrimSilence", false)) {
    outBuf = Buffer.from(await resolved.trimSilence(outBuf));
  }
  if (
    job.modelId === "ffmpeg:transform" &&
    strParam(snapshot, "ffmpegColorGrade", "none") === "h3-soft"
  ) {
    outBuf = Buffer.from(await resolved.applyColorGrade(outBuf));
  }
  if (job.modelId === "ffmpeg:smooth-silence") {
    outBuf = Buffer.from(await resolved.trimSilence(outBuf));
  }
  if (job.modelId === "ffmpeg:color-grade") {
    const look = strParam(snapshot, "gradeLook", strParam(snapshot, "presetId", "jutsu"));
    outBuf = Buffer.from(
      look === "jutsu"
        ? await resolved.applyColorGrade(outBuf)
        : await resolved.gradeTalkingHead(outBuf, {
            handheldSelfie: look === "talking-head-selfie",
          }),
    );
  }

  return { outBuf, produced };
}

// Saves the file (and Split's part B), probes its metadata, and completes the job and node.
async function settleCanvasFfmpegStep(
  job: CanvasJob,
  dir: string,
  outBuf: Buffer,
  produced: ProducedFile,
  resolved: ExecuteCanvasFfmpegDeps,
  lease: RenderLease,
): Promise<string> {
  // Even a delayed Blob PUT must not overwrite a new owner's output (including Split B).
  if (!await lease.renew()) throw new RenderLeaseLost();
  const snapshot = job.inputSnapshot ?? {};
  const slug = job.modelId === "ffmpeg:export" || job.modelId === "ffmpeg:frame-grab" ? exportFileSlug(snapshot) : "";
  const pathname = `canvas/${job.clerkUserId}/${job._id.toHexString()}-${lease.token}${slug ? `-${slug}` : ""}.${produced.ext}`;
  // Split's part B is saved first, at the path its edges derive from the main URL.
  if (job.modelId === "ffmpeg:split") {
    await resolved.persistBuffer(
      await readFile(join(dir, extraOutputPathname(produced.file, SPLIT_SECOND_HANDLE))),
      extraOutputPathname(pathname, SPLIT_SECOND_HANDLE),
      produced.contentType,
    );
  }
  const outputUrl = await resolved.persistBuffer(outBuf, pathname, produced.contentType);
  // Length, sound, and size of the new file, so the assistant can reason about it.
  let outputMeta: CanvasMediaMeta | undefined;
  if (produced.kind !== "image") {
    await writeFile(join(dir, `final.${produced.ext}`), outBuf);
    const probed = parseMediaProbe(await resolved.probeStderr(dir, `final.${produced.ext}`).catch(() => ""));
    if (isUsableProbe(probed)) outputMeta = mediaMetaFromProbe(outputUrl, probed);
  }

  await markJobCompleted(
    job,
    {
      outputUrl,
      outputKind: produced.kind,
      includeCostInPatch: false,
      ...(outputMeta ? { extraNodePatch: { outputMeta } } : {}),
    },
    {
      updateCanvasJob: resolved.updateCanvasJob,
      updateCanvasNodeState: resolved.updateCanvasNodeState,
      now: resolved.now,
    },
  );

  return outputUrl;
}

// Renders a fused chain in one temp folder: each step reads the previous step's local file
// through its fused:// input, and every step is still saved so each card keeps its preview.
async function executeFusedFfmpegChain(
  head: CanvasJob,
  resolved: ExecuteCanvasFfmpegDeps,
): Promise<RenderResult> {
  const steps = [head];
  for (const id of head.fusedJobIds ?? []) {
    const follower = ObjectId.isValid(id) ? await resolved.findCanvasJob(new ObjectId(id)) : null;
    if (!follower || follower.provider !== 'ffmpeg' || follower.fusedIntoJobId !== head._id.toHexString() ||
        !follower.canvasId.equals(head.canvasId) || follower.clerkUserId !== head.clerkUserId) {
      return { outcome: 'failed', error: UPSTREAM_FAILED_ERROR };
    }
    steps.push(follower);
  }
  const root = await mkdtemp(join(tmpdir(), "canvas-ffmpeg-chain-"));
  const localFiles = new Map<string, string>();
  // A retried chain reuses steps that already finished from their saved file.
  const savedUrls = new Map(
    steps
      .filter((j): j is CanvasJob => j?.status === "completed" && Boolean(j.outputUrl))
      .map((j) => [fusedOutputRef(j.nodeId), j.outputUrl!] as const),
  );
  const stepDeps: ExecuteCanvasFfmpegDeps = {
    ...resolved,
    downloadToFile: (url, dest) => {
      const local = localFiles.get(url);
      if (local) return copyFile(local, dest);
      const saved = savedUrls.get(url);
      if (saved) return resolved.downloadToFile(saved, dest);
      if (isFusedOutputRef(url)) throw new Error("合併執行的上一步沒有產生輸出");
      return resolved.downloadToFile(url, dest);
    },
  };
  let headUrl = head.status === 'completed' ? head.outputUrl : undefined;
  let failure: string | undefined;
  try {
    for (const [i, step] of steps.entries()) {
      if (step.status === 'completed') continue;
      if (step.status === 'failed' || step.refundedAt) {
        failure ??= step.error || UPSTREAM_FAILED_ERROR;
        continue;
      }
      // Claim each step only after its predecessor committed. A crash leaves no locked tail.
      const lease = await resolved.claimRender(step);
      if (!lease) return { outcome: 'busy' };
      const owned = { ...stepDeps, ...fencedWriters(lease, resolved) };
      const heartbeat = setInterval(() => {
        // A transient outage is allowed; publication always rechecks the unexpired token.
        void lease.renew().catch(() => false);
      }, RENDER_LEASE_MS / 3);
      heartbeat.unref();
      const dir = join(root, `step-${i}`);
      try {
        if (failure) {
          await failCanvasFfmpegJob(step, UPSTREAM_FAILED_ERROR, owned);
          continue;
        }
        await mkdir(dir);
        try {
          const intermediate = i < steps.length - 1;
          const { outBuf, produced } = await renderCanvasFfmpegStep(step, dir, owned, intermediate);
          if (intermediate) {
            const kept = join(root, `out-${i}.${produced.ext}`);
            await writeFile(kept, outBuf);
            localFiles.set(fusedOutputRef(step.nodeId), kept);
          }
          const url = await settleCanvasFfmpegStep(step, dir, outBuf, produced, owned, lease);
          if (i === 0) headUrl = url;
        } catch (error) {
          if (error instanceof RenderLeaseLost) throw error;
          failure = error instanceof Error ? error.message : 'FFmpeg 處理失敗';
          await failCanvasFfmpegJob(step, failure, owned);
        }
      } finally {
        clearInterval(heartbeat);
        await rm(dir, { recursive: true, force: true });
      }
    }
    return headUrl ? { outcome: 'completed', outputUrl: headUrl }
      : { outcome: 'failed', error: failure || UPSTREAM_FAILED_ERROR };
  } catch (error) {
    if (error instanceof RenderLeaseLost) return { outcome: 'busy' };
    throw error;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
