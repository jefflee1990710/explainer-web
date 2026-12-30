// Scro Tool nodes (`scro:*`): auto captions and TTS / Life / Poster finish in the request;
// every other tool hands off to a Scro domain job (video, jutsu, teleport, explainer frame).

import { motionOutputType } from '../../catalog/motion-models';
import { isImageEstimation, NORMAL_ESTIMATION_MODEL_ID, DEPTH_NORMAL_ENDPOINT } from '../../core/image-estimation';
import { normalizeDepth, pollEstimation, readEstimationImage, readDepthSource, RetryDepth, submitEstimation } from '../depth-estimation';
import { alignNormals, depthToNormals } from '../normal-estimation';
import type { CanvasOutputKind } from "@/model/canvas";
import { normalizeCaptionLanguage } from "@/service/canvas/core/captions";
import { transcribeCaptionVideo } from "@/service/canvas/execution/caption-transcribe";
import { markJobCompleted } from "@/service/canvas/execution/job-ledger";
import { settleCompletedJob, settleFailedJob } from "@/service/canvas/execution/jobs/settle";
import { validateScroToolInputs } from "@/service/canvas/execution/scro-dispatch";
import { completedResult, runningResult } from "@/service/canvas/execution/providers/shared";
import type { CanvasProviderAdapter } from "@/service/canvas/execution/providers/types";
import { isElevenLabsConfigured } from "@/service/voice/elevenlabs";
import { cleanSpeechVideo } from "@/service/canvas/execution/clean-speech";
import { smartReframeVideo } from "@/service/canvas/execution/smart-reframe";
import { DEFAULT_SPEECH_CUT_OPTIONS } from "@/service/canvas/core/speech-cuts";
import { REFRAME_ASPECTS, type ReframeAspect } from "@/service/canvas/core/smart-reframe";

const SYNC_TOOL_IDS = new Set(["scro:tts", "scro:life", "scro:poster", "scro:scene-cutaway", "scro:character"]);

export const scroProvider: CanvasProviderAdapter = {
  provider: "scro",
  presetFromCatalog: false,
  credentialError: (spec, { depth }) => {
    const cutaway = spec.id === 'scro:scene-cutaway';
    if (cutaway && !process.env.OPENROUTER_API_KEY?.trim()) return '45° 場景剖面圖需要設定 OPENROUTER_API_KEY。';
    if ((cutaway || motionOutputType(spec.id)) && !process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() && !process.env.GOOGLE_API_KEY?.trim()) {
      return `${cutaway ? '45° 場景剖面圖' : 'Motion Graphics'} 需要設定 GOOGLE_GENERATIVE_AI_API_KEY 或 GOOGLE_API_KEY。`;
    }
    if (isImageEstimation(spec.id) && (!depth?.key || typeof depth.nearWhite !== 'boolean')) {
      return spec.id === NORMAL_ESTIMATION_MODEL_ID ? '法線圖估算服務尚未啟用。' : '深度估算服務尚未啟用。';
    }
    if ((spec.id === "scro:auto-captions" || spec.id === "scro:clean-speech") && !isElevenLabsConfigured()) {
      return "ElevenLabs 尚未設定 API Key（ELEVENLABS_API_KEY），暫時無法辨識語音。";
    }
    if (spec.id === "scro:smart-reframe" && !process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()) {
      return "Google AI Studio 尚未設定 API Key（GOOGLE_GENERATIVE_AI_API_KEY），暫時無法追蹤主體。";
    }
    if (spec.id === "scro:talking-head-clip") {
      if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim()) {
        return "Talking Head 需要設定 GOOGLE_GENERATIVE_AI_API_KEY。";
      }
      if (!isElevenLabsConfigured()) return "Talking Head 需要設定 ELEVENLABS_API_KEY。";
      if (!process.env.OPENROUTER_API_KEY?.trim()) return "Talking Head 需要設定 OPENROUTER_API_KEY。";
    }
    return undefined;
  },
  validateInputs: (spec, node, inputs) => validateScroToolInputs(spec.id, node, inputs),
  dispatch: async (ctx) => {
    const { spec, node, inputs, resolved } = ctx;
    const params = node.data.toolParams ?? {};

    if (isImageEstimation(spec.id)) {
      const normal = spec.id === NORMAL_ESTIMATION_MODEL_ID;
      const { depth } = resolved;
      const { originalImage, derivedFrom } = ctx.initialJob.inputSnapshot;
      if (!depth?.key || typeof depth.nearWhite !== 'boolean' || spec.available !== true || spec.runtimeStatus === 'unavailable' ||
          (normal && ctx.initialJob.inputSnapshot.normalEndpoint !== DEPTH_NORMAL_ENDPOINT) ||
          !Number.isFinite(ctx.initialJob.chargedUsd) || ctx.initialJob.chargedUsd <= 0 || spec.basePriceUsd !== ctx.initialJob.chargedUsd ||
          typeof originalImage !== 'string') throw Error('影像估算未啟用或報價已變更。');
      const source = await readDepthSource(originalImage, depth);
      if (source.version !== derivedFrom) throw Error('原圖已變更，請重新執行。');
      const url = await depth.persist(source.png, `canvas/${ctx.clerkUserId}/${ctx.jobIdHex}-source.png`, 'image/png');
      const { requestId } = await submitEstimation(url, depth);
      return runningResult(ctx, { externalJobId: requestId });
    }

    if (spec.id === "scro:clean-speech") {
      if (!inputs.video) throw new Error("智慧去口誤需要輸入有聲音的影片");
      const out = await cleanSpeechVideo({
        videoUrl: inputs.video,
        language: normalizeCaptionLanguage(params.captionLanguage ?? node.data.presetId),
        options: {
          fillers: params.cleanFillers !== false,
          repeats: params.cleanRepeats !== false,
          maxPauseSec:
            typeof params.cleanMaxPauseSec === "number"
              ? Math.min(5, Math.max(0, params.cleanMaxPauseSec))
              : DEFAULT_SPEECH_CUT_OPTIONS.maxPauseSec,
        },
        pathname: `canvas/${ctx.clerkUserId}/${ctx.jobIdHex}.mp4`,
      });
      return completedResult(ctx, {
        outputUrl: out.outputUrl,
        outputKind: "video",
        extraNodePatch: { text: out.report, ...(out.outputMeta ? { outputMeta: out.outputMeta } : {}) },
      });
    }

    if (spec.id === "scro:smart-reframe") {
      if (!inputs.video) throw new Error("智慧重新構圖需要輸入影片");
      const aspect = String(params.reframeAspect ?? "9:16");
      const out = await smartReframeVideo({
        videoUrl: inputs.video,
        aspect: (REFRAME_ASPECTS as readonly string[]).includes(aspect) ? (aspect as ReframeAspect) : "9:16",
        resolution: params.reframeResolution === "720p" ? "720p" : "1080p",
        motion: params.reframeMotion === "follow" ? "follow" : "steady",
        focus: typeof params.reframeFocus === "string" ? params.reframeFocus.slice(0, 200) : "",
        pathname: `canvas/${ctx.clerkUserId}/${ctx.jobIdHex}.mp4`,
      });
      return completedResult(ctx, {
        outputUrl: out.outputUrl,
        outputKind: "video",
        extraNodePatch: { text: out.report, ...(out.outputMeta ? { outputMeta: out.outputMeta } : {}) },
      });
    }

    if (spec.id === "scro:auto-captions") {
      const videoUrl = inputs.video;
      if (!videoUrl) throw new Error("自動字幕需要輸入有聲音的影片");
      const language = normalizeCaptionLanguage(node.data.toolParams?.captionLanguage ?? node.data.presetId);
      const out = await transcribeCaptionVideo({
        videoUrl,
        language,
        pathname: `canvas/${ctx.clerkUserId}/${ctx.jobIdHex}.srt`,
      });
      return completedResult(ctx, {
        outputUrl: out.outputUrl,
        outputKind: "text",
        extraNodePatch: {
          text: out.srt,
          outputMeta: { url: out.outputUrl, captionTimings: out.captionTimings },
        },
      });
    }

    if (SYNC_TOOL_IDS.has(spec.id) || motionOutputType(spec.id)) {
      const out = await resolved.executeScroSyncNode({
        clerkUserId: ctx.clerkUserId,
        jobIdHex: ctx.jobIdHex,
        canvasIdHex: ctx.canvasIdHex,
        upstreamScene: ctx.initialJob.inputSnapshot.upstreamScene,
        modelId: spec.id,
        node,
        inputs,
      });
      // Keep the generated artwork alongside the render through ledger settlement.
      return completedResult(ctx, out);
    }

    const submitted = await resolved.submitScroAsyncNode({
      clerkUserId: ctx.clerkUserId,
      chargedUsd: ctx.initialJob.chargedUsd,
      canvasIdHex: ctx.canvasIdHex,
      jobIdHex: ctx.jobIdHex,
      modelId: spec.id,
      node,
      inputs,
    });
    return runningResult(ctx, {
      domainKind: submitted.domainKind,
      externalJobId: submitted.externalJobId,
      ...(submitted.statusUrl ? { statusUrl: submitted.statusUrl } : {}),
    });
  },
  poll: async (job, resolved) => {
    if (isImageEstimation(job.modelId)) {
      const { depth } = resolved;
      const normal = job.modelId === NORMAL_ESTIMATION_MODEL_ID;
      const fromDepth = normal && job.inputSnapshot.normalEndpoint === DEPTH_NORMAL_ENDPOINT;
      const prediction = normal && !fromDepth ? 'normals' : 'depth';
      if (!job.externalJobId || !depth?.key || (prediction === 'depth' && typeof depth.nearWhite !== 'boolean')) return job;
      const { width, height, derivedFrom } = job.inputSnapshot;
      if (typeof width !== 'number' || typeof height !== 'number' || typeof derivedFrom !== 'string') {
        return settleFailedJob(job, '缺少原圖版本或尺寸。', resolved);
      }
      let png: Buffer;
      try {
        const result = await pollEstimation(job.externalJobId, depth, prediction, typeof job.inputSnapshot.normalEndpoint === 'string' ? job.inputSnapshot.normalEndpoint : undefined);
        if (result.status === 'pending') return job;
        const image = await readEstimationImage(result.url, depth, prediction);
        png = prediction === 'normals' ? await alignNormals(image, width, height) : await normalizeDepth(image, width, height, depth.nearWhite === true);
        if (fromDepth) png = await depthToNormals(png);
      } catch (error) {
        if (error instanceof RetryDepth || error instanceof TypeError || error instanceof DOMException) return job;
        // Keep stage diagnostics server-side; client serialization exposes only safe issue codes.
        console.error('Canvas image estimation failed', { jobId: job._id.toHexString(), prediction, reason: error instanceof Error ? error.message : 'Unknown error' });
        return settleFailedJob(job, normal ? '法線圖估算失敗或無法驗證 RGB 圖。' : '深度估算失敗或無法驗證灰階圖。', resolved);
      }
      const path = `canvas/${job.clerkUserId}/${job._id.toHexString()}.png`;
      const outputUrl = await depth.persist(png, path, 'image/png').catch(() => null);
      if (!outputUrl) return job;
      return markJobCompleted(job, { outputUrl, outputKind: 'image',
        extraNodePatch: { outputMeta: { url: outputUrl, width, height, derivedFrom } } }, resolved);
    }
    if (job.modelId === "scro:talking-head-clip") {
      const statusUrl = job.statusUrl
        || (job.externalJobId ? `https://openrouter.ai/api/v1/videos/${encodeURIComponent(job.externalJobId)}` : undefined);
      if (!statusUrl) return job;
      const { pollGenerationStatus } = await import("./shared");
      return pollGenerationStatus(job, resolved, {
        label: "HeyGen Avatar 6",
        fetchStatus: () => resolved.fetchOpenRouterStatus(statusUrl),
        outputUrl: (remote) => remote.video?.url || remote.images?.[0]?.url,
        missingOutputMessage: "Talking Head 任務已完成但未回傳影片",
      });
    }
    if (
      !job.externalJobId ||
      (job.domainKind !== "video" &&
        job.domainKind !== "jutsu" &&
        job.domainKind !== "teleport" &&
        job.domainKind !== "explainer_frame")
    ) {
      return job;
    }
    const pollRes = await resolved
      .pollScroAsyncJob({
        clerkUserId: job.clerkUserId,
        canvasIdHex: job.canvasId.toHexString(),
        domainKind: job.domainKind,
        externalJobId: job.externalJobId,
      })
      .catch(() => ({ status: "running" as const }));

    if (pollRes.status === "failed") {
      return settleFailedJob(job, pollRes.error, resolved);
    }
    if (pollRes.status === "completed") {
      // Scro domain jobs that already wrote to Vercel Blob need no second copy.
      if (pollRes.outputUrl.includes(".public.blob.vercel-storage.com/")) {
        const outputKind: CanvasOutputKind = job.outputKind ?? "video";
        return markJobCompleted(job, { outputUrl: pollRes.outputUrl, outputKind }, resolved);
      }
      return settleCompletedJob(job, pollRes.outputUrl, resolved);
    }
    return job;
  },
};
