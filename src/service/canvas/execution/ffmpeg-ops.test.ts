import { fixtureClaim } from './ffmpeg-lease.fixture';
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { ObjectId } from "mongodb";
import { parseKeepRanges } from "@/service/canvas/execution/ffmpeg-edit";
import {
  buildCanvasFfmpegArgs,
  executeCanvasFfmpegJob,
} from "@/service/canvas/execution/ffmpeg-ops";

describe("canvas ffmpeg ops — arg builders", () => {
  it("builds ffmpeg:concat args normalizing resolution and silent clips across cut/pad/fade", () => {
    const cutArgs = buildCanvasFfmpegArgs(
      "ffmpeg:concat",
      { ffmpegTransition: "cut" },
      {
        videoFiles: ["v0.mp4", "v1.mp4"],
        hasAudioByVideo: [true, false],
        durationsSec: [4, 5],
      },
      "out.mp4",
    ).join(" ");

    assert.match(cutArgs, /anullsrc/);
    assert.match(cutArgs, /concat=n=2:v=1:a=1/);

    const padArgs = buildCanvasFfmpegArgs(
      "ffmpeg:concat",
      { ffmpegTransition: "pad-200ms" },
      {
        videoFiles: ["v0.mp4", "v1.mp4"],
        hasAudioByVideo: [true, true],
        durationsSec: [4, 5],
      },
      "out.mp4",
    ).join(" ");
    assert.match(padArgs, /tpad=stop_mode=clone:stop_duration=0\.2/);

    const fadeArgs = buildCanvasFfmpegArgs(
      "ffmpeg:concat",
      { ffmpegTransition: "fade" },
      {
        videoFiles: ["v0.mp4", "v1.mp4"],
        hasAudioByVideo: [true, true],
        durationsSec: [4, 5],
      },
      "out.mp4",
    ).join(" ");
    assert.match(fadeArgs, /xfade=transition=fade/);
  });

  it("builds ffmpeg:audio-mux args for replace and mix-ducking modes", () => {
    const replaceArgs = buildCanvasFfmpegArgs(
      "ffmpeg:audio-mux",
      { ffmpegMixMode: "replace", ffmpegAudioGainDb: -3 },
      {
        videoFiles: ["in.mp4"],
        audioFile: "vo.mp3",
        hasAudioByVideo: [true],
      },
      "out.mp4",
    ).join(" ");

    assert.match(replaceArgs, /-map 0:v:0/);
    assert.match(replaceArgs, /volume=-3dB/);

    const duckArgs = buildCanvasFfmpegArgs(
      "ffmpeg:audio-mux",
      { ffmpegMixMode: "mix-ducking", ffmpegAudioGainDb: 0 },
      {
        videoFiles: ["in.mp4"],
        audioFile: "vo.mp3",
        hasAudioByVideo: [true],
      },
      "out.mp4",
    ).join(" ");

    assert.match(duckArgs, /sidechaincompress/);
    assert.match(duckArgs, /amix=inputs=2/);
  });

  it("builds ffmpeg:trim-speed args and skips audio filter when silent", () => {
    const withAudio = buildCanvasFfmpegArgs(
      "ffmpeg:trim-speed",
      { ffmpegStartSec: 1.5, ffmpegEndSec: 5.5, ffmpegSpeed: 1.25 },
      { videoFiles: ["in.mp4"], hasAudioByVideo: [true] },
      "out.mp4",
    ).join(" ");
    assert.match(withAudio, /-ss 1\.5/);
    assert.match(withAudio, /-to 5\.5/);
    assert.match(withAudio, /setpts=PTS\/1\.25/);
    assert.match(withAudio, /atempo=1\.25/);

    const silent = buildCanvasFfmpegArgs(
      "ffmpeg:trim-speed",
      { ffmpegSpeed: 1.5 },
      { videoFiles: ["in.mp4"], hasAudioByVideo: [false] },
      "out.mp4",
    ).join(" ");
    assert.match(silent, /setpts=PTS\/1\.5/);
    assert.doesNotMatch(silent, /atempo/);
  });

  it("builds ffmpeg:transform args for 9:16, 16:9, and 1:1", () => {
    const portraitCrop = buildCanvasFfmpegArgs(
      "ffmpeg:transform",
      { aspectRatio: "9:16", ffmpegCropMode: "center-crop" },
      { videoFiles: ["in.mp4"], hasAudioByVideo: [true] },
      "out.mp4",
    ).join(" ");
    assert.match(portraitCrop, /1080:1920/);
    assert.match(portraitCrop, /crop=1080:1920/);

    const landscapePad = buildCanvasFfmpegArgs(
      "ffmpeg:transform",
      { aspectRatio: "16:9", ffmpegCropMode: "fit-pad" },
      { videoFiles: ["in.mp4"], hasAudioByVideo: [true] },
      "out.mp4",
    ).join(" ");
    assert.match(landscapePad, /pad=1920:1080/);

    const squareCrop = buildCanvasFfmpegArgs(
      "ffmpeg:transform",
      { aspectRatio: "1:1", ffmpegCropMode: "center-crop" },
      { videoFiles: ["in.mp4"], hasAudioByVideo: [true] },
      "out.mp4",
    ).join(" ");
    assert.match(squareCrop, /1080:1080/);
  });

  it("copies the input for post-only ops", () => {
    for (const id of ["ffmpeg:color-grade", "ffmpeg:smooth-silence"]) {
      const args = buildCanvasFfmpegArgs(
        id,
        {},
        { videoFiles: ["in.mp4"], hasAudioByVideo: [true] },
        "out.mp4",
      );
      assert.deepEqual(args, ["-y", "-i", "in.mp4", "-c", "copy", "out.mp4"]);
    }
  });
});

describe("canvas edit nodes", () => {
  const local = {
    videoFiles: ["in.mp4"],
    hasAudioByVideo: [true],
    durationsSec: [6],
    targetWidth: 640,
    targetHeight: 360,
  };

  it("keeps only the listed ranges", () => {
    assert.deepEqual(parseKeepRanges("0-1, 3-4", 6), [
      { start: 0, end: 1 },
      { start: 3, end: 4 },
    ]);
    const args = buildCanvasFfmpegArgs(
      "ffmpeg:keep-ranges",
      { toolParams: { ffmpegRanges: "0-1, 4-6" } },
      local,
      "out.mp4",
    ).join(" ");
    assert.match(args, /trim=start=0:end=1/);
    assert.match(args, /trim=start=4:end=6/);
    assert.match(args, /concat=n=2/);
  });

  it("builds volume, fades, crop, rotate, overlay, still, grab, and burn args", () => {
    assert.match(
      buildCanvasFfmpegArgs("ffmpeg:volume", { toolParams: { ffmpegVolumeMode: "loudnorm" } }, local, "out.mp4").join(" "),
      /loudnorm=I=-16/,
    );
    assert.match(
      buildCanvasFfmpegArgs("ffmpeg:audio-fade", { toolParams: { ffmpegFadeInSec: 0.2, ffmpegFadeOutSec: 0.3 } }, local, "out.mp4").join(" "),
      /afade=t=in:st=0:d=0\.200/,
    );
    assert.match(
      buildCanvasFfmpegArgs("ffmpeg:fade", {}, local, "out.mp4").join(" "),
      /fade=t=in/,
    );
    assert.match(
      buildCanvasFfmpegArgs(
        "ffmpeg:crop",
        { toolParams: { ffmpegCropMode: "custom", ffmpegCropX: 10, ffmpegCropY: 20, ffmpegCropW: 100, ffmpegCropH: 80 } },
        local,
        "out.mp4",
      ).join(" "),
      /crop=100:80:10:20/,
    );
    assert.match(
      buildCanvasFfmpegArgs("ffmpeg:rotate", { toolParams: { ffmpegRotate: "180" } }, local, "out.mp4").join(" "),
      /transpose=1,transpose=1/,
    );
    assert.match(
      buildCanvasFfmpegArgs(
        "ffmpeg:overlay",
        { toolParams: { ffmpegOverlayPosition: "center", ffmpegOverlayOpacity: 0.5 } },
        { ...local, imageFile: "logo.png" },
        "out.mp4",
      ).join(" "),
      /colorchannelmixer=aa=0\.50/,
    );
    assert.match(
      buildCanvasFfmpegArgs(
        "ffmpeg:image-to-video",
        { aspectRatio: "1:1", toolParams: { ffmpegDurationSec: 2 } },
        { videoFiles: [], hasAudioByVideo: [], imageFile: "still.png" },
        "out.mp4",
      ).join(" "),
      /1080:1080/,
    );
    assert.match(
      buildCanvasFfmpegArgs("ffmpeg:frame-grab", { toolParams: { ffmpegAtSec: 1.5 } }, local, "out.jpg").join(" "),
      /-ss 1\.500 -frames:v 1/,
    );
    assert.match(
      buildCanvasFfmpegArgs("ffmpeg:frame-grab", { toolParams: { ffmpegFramePick: "start", ffmpegAtSec: 4 } }, local, "out.jpg").join(" "),
      /-ss 0\.000 -frames:v 1/,
    );
    assert.match(
      buildCanvasFfmpegArgs("ffmpeg:frame-grab", { toolParams: { ffmpegFramePick: "end", ffmpegAtSec: 1 } }, local, "out.jpg").join(" "),
      /-map 0:v:0 -an -fps_mode passthrough -update 1 -q:v 3 out\.jpg/,
    );
    const burned = buildCanvasFfmpegArgs(
      "ffmpeg:burn-subtitles",
      { prompt: "你好" },
      { ...local, subtitleFile: "subs.ass" },
      "out.mp4",
    ).join(" ");
    assert.match(burned, /subtitles=subs\.ass/);
  });
});

describe("canvas ffmpeg ops — post-only nodes", () => {
  async function runPostOnly(modelId: string, toolParams: Record<string, unknown>) {
    const jobId = new ObjectId();
    const calls: string[] = [];
    let selfie: boolean | undefined;
    const res = await executeCanvasFfmpegJob(jobId, {
      claimRender: fixtureClaim,
      findCanvasJob: async () => ({
        _id: jobId,
        clerkUserId: "user-1",
        canvasId: new ObjectId(),
        nodeId: "n1",
        provider: "ffmpeg",
        modelId,
        providerModelId: modelId.replace("ffmpeg:", ""),
        status: "queued",
        domainKind: "worker_ffmpeg",
        inputSnapshot: { video: "https://blob.example/in.mp4", toolParams },
        chargedUsd: 0,
        outputKind: "video",
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      downloadToFile: async (_url, dest) => writeFile(dest, Buffer.from("in")),
      probeStderr: async () => "Stream #0:0: Video: h264\nStream #0:1: Audio: aac",
      runFfmpeg: async (dir, args) => writeFile(join(dir, args[args.length - 1]!), Buffer.from("copy")),
      trimSilence: async (buf) => {
        calls.push("silence");
        return buf;
      },
      applyColorGrade: async (buf) => {
        calls.push("jutsu");
        return buf;
      },
      gradeTalkingHead: async (buf, opts) => {
        calls.push("talking-head");
        selfie = opts?.handheldSelfie;
        return buf;
      },
      persistBuffer: async (_, path, mime) => {
        if (modelId === "ffmpeg:frame-grab") calls.push(path, mime);
        return "https://blob.example/out.mp4";
      },
      updateCanvasJob: async () => {},
      updateCanvasNodeState: async () => {},
    });
    return { res, calls, selfie };
  }

  it("persists named lossless tail frames and keeps JPEG as the default", async () => {
    const png = await runPostOnly("ffmpeg:frame-grab", { ffmpegFramePick: "end", ffmpegFrameFormat: "png", ffmpegFileName: "CD_S001_LAST" });
    assert.match(png.calls[0]!, /-CD_S001_LAST\.png$/);
    assert.equal(png.calls[1], "image/png");
    const jpg = await runPostOnly("ffmpeg:frame-grab", {});
    assert.equal(jpg.calls[1], "image/jpeg");
  });

  it("runs the talking-head selfie grade", async () => {
    const out = await runPostOnly("ffmpeg:color-grade", { gradeLook: "talking-head-selfie" });
    assert.equal(out.res.outcome, "completed");
    assert.deepEqual(out.calls, ["talking-head"]);
    assert.equal(out.selfie, true);
  });

  it("runs the jutsu grade by default", async () => {
    const out = await runPostOnly("ffmpeg:color-grade", {});
    assert.deepEqual(out.calls, ["jutsu"]);
  });

  it("runs smooth silence", async () => {
    const out = await runPostOnly("ffmpeg:smooth-silence", {});
    assert.deepEqual(out.calls, ["silence"]);
  });
});

describe("canvas ffmpeg ops — worker execution", () => {
  it("fails ffmpeg:extract-audio cleanly when source video has no audio stream", async () => {
    const jobId = new ObjectId();
    const canvasId = new ObjectId();
    let updatedStatus = "";
    let updatedError = "";

    const res = await executeCanvasFfmpegJob(jobId, {
      claimRender: fixtureClaim,
      findCanvasJob: async () => ({
        _id: jobId,
        clerkUserId: "user-1",
        canvasId,
        nodeId: "n1",
        provider: "ffmpeg",
        modelId: "ffmpeg:extract-audio",
        providerModelId: "extract-audio",
        status: "queued",
        domainKind: "worker_ffmpeg",
        inputSnapshot: { video: "https://blob.example/silent.mp4" },
        chargedUsd: 0,
        outputKind: "audio",
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
      downloadToFile: async () => {},
      probeStderr: async () => "Stream #0:0: Video: h264, yuv420p, 1080x1920",
      runFfmpeg: async () => {},
      updateCanvasJob: async (_id, _uid, update) => {
        if (update.$set?.status) updatedStatus = update.$set.status;
        if (update.$set?.error) updatedError = update.$set.error;
      },
      updateCanvasNodeState: async () => {},
    });

    assert.equal(res.outcome, "failed");
    assert.match(res.error, /音訊|audio/i);
    assert.equal(updatedStatus, "failed");
    assert.match(updatedError, /音訊|audio/i);
  });
});
